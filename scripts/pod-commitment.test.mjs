import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {onRequest} from '../functions/api/admin/workshop-capacity.js';
import {verifyCommitment} from './pod-commitment.mjs';
import {onRequestPost} from '../functions/api/checkout-prepare-payment.js';
const prefix='site.admin.printing.v1.';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
 CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value TEXT,is_public INTEGER,updated_by_user_id INTEGER,updated_at TEXT);
 CREATE TABLE orders(order_id INTEGER PRIMARY KEY,order_number,user_id,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,shipping_address1,shipping_city,shipping_country,created_at,updated_at);
 CREATE TABLE order_items(order_item_id INTEGER PRIMARY KEY,order_id,product_id,sku,product_name,quantity,unit_price_cents,line_subtotal_cents,requires_shipping);
 CREATE TABLE order_status_history(order_id,history_id,created_at,new_status);
 CREATE TABLE products(product_id INTEGER PRIMARY KEY,sku,price_cents);
 CREATE TABLE payments(payment_id,order_id,provider,payment_status,paid_at,provider_payment_id,provider_order_id);
 INSERT INTO orders(order_id,order_status,payment_status,fulfillment_type,currency,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents) VALUES(42,'pending','pending','shipping','CAD',9800,1000,900,1391,11091);
 INSERT INTO order_items VALUES(1,42,41,'RING','Workshop ring',1,5000,5000,1),(2,42,42,'MUG','Printed mug',2,2400,4800,1);
 INSERT INTO products VALUES(42,'MUG',2400);
 INSERT INTO order_status_history VALUES(42,1,'2026-01-01','pending');`);
 let writes=0;
 const DB={prepare:q=>({bind:(...args)=>({
   first:async()=>q.includes('FROM sessions')?{user_id:args[0]==='second'?8:7,is_active:1,role:'admin'}:sql.prepare(q).get(...args),
   all:async()=>({results:sql.prepare(q).all(...args)}),
   run:async()=>{writes++;return {meta:sql.prepare(q).run(...args)}}
 })})};
 const set=(k,v)=>sql.prepare('INSERT OR REPLACE INTO app_settings VALUES(?,?,0,7,CURRENT_TIMESTAMP)').run(prefix+k,JSON.stringify(v));
 const now=Date.now(),suffix='maple.r1.mug';
 const proof={design:'maple',revision:'r1',type:'mug',at:now,price:2400,route:'workshop',status:'REVIEW_ONLY',holds:[],
  capacityRevision:1,plan:{qty:2,shippingPaid:600,image:'a'.repeat(64)},dispatchAllowed:false};
 const match={...proof,product:42,sku:'MUG',reviewedAt:now,units:2,print:proof.plan.image};
 set('match.'+suffix,match);set('proof.'+suffix,proof);set('rights.'+suffix,{history:[{mode:'approve',actor:8}]});
 set('capacity.mug',{available:true,units:2,version:1});
 const delivery=new Date(now+3*86400000).toISOString().slice(0,10);
 const plans=[{line:1,route:'native',source:'',delivery,shipping:300},{line:2,route:'workshop',source:suffix,delivery,shipping:600}];
 const origin='https://example.invalid';
 async function send(mode,override={},auth=true){
  const value={action:'commitment',mode,orderId:42,...(mode==='read'?{}:{plans}),...override};
  const body=JSON.stringify(value);
  const r=await onRequest({env:{DB},request:new Request(origin+'/api/admin/workshop-capacity',{method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json','Content-Length':String(body.length),Cookie:auth?(auth==='second'?'dd_auth_token=second':'dd_auth_token=test'):''}})});
  const result=await r.json();assert.equal(result.dispatchAllowed,false);return result;
 }
 return {DB,sql,set,plans,send,proof,match,now,writes:()=>writes};
}
test('pending mixed basket binds exact planned lines and only persists an explicit record',async()=>{
 const x=fixture();
 assert.equal((await x.send('read',{},false)).error,'ADMIN_REQUIRED');
 assert.equal((await x.send('read')).lines.length,2);
 assert.equal((await x.send('review')).recorded,false);
 assert.equal(x.writes(),0);
 assert.equal((await x.send('record')).recorded,true);
 assert.equal((await x.send('record')).recorded,true);
 assert.equal(x.writes(),1);
 assert.equal(await verifyCommitment(x.DB,42),true);
 assert.equal(await verifyCommitment(x.DB,42,x.now+86400001),false);
 const alter=x.plans.map(p=>({...p}));
 alter[0].delivery='2099-01-01';
 assert.equal((await x.send('record',{plans:alter})).error,'PLAN_REVIEW');
 const conflict=x.plans.map(p=>({...p}));
 conflict[0].delivery=new Date(x.now+4*86400000).toISOString().slice(0,10);
 assert.equal((await x.send('record',{plans:conflict})).error,'PLAN_CONFLICT');
 assert.equal(x.writes(),1);
});
test('misallocation, duplicate lines, stale evidence, insufficient capacity and supplier routing fail closed',async()=>{
 const x=fixture();
 for(const changes of [{shipping:601},{shipping:0},{line:1},{source:'unmatched.r1.mug'},{delivery:'2026-02-30'},{route:'printify'}, {price:1}]){
  assert.equal((await x.send('record',{plans:[x.plans[0],{...x.plans[1],...changes}]})).error,'PLAN_REVIEW');
 }
 x.set('capacity.mug',{available:true,units:1,version:1});
 assert.equal((await x.send('record')).error,'PLAN_REVIEW');
 x.set('capacity.mug',{available:true,units:2,version:1});
 x.set('rights.maple.r1.mug',{history:[{mode:'hold'}]});
 assert.equal((await x.send('record')).error,'PLAN_REVIEW');
 assert.equal(x.writes(),0);
});
test('remote development handoff rejects a changed commitment before any provider request or payment write',async t=>{
 const remote=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected network')});
 for(const statement of ["UPDATE order_items SET sku='CHANGED' WHERE order_item_id=2","UPDATE orders SET shipping_cents=1000,total_cents=11191","UPDATE orders SET fulfillment_type='pickup'","UPDATE order_status_history SET new_status='cancelled'"]){
  const x=fixture();assert.equal((await x.send('record')).recorded,true);x.sql.exec(statement);
  const env={DB:x.DB,DND_ENVIRONMENT:'development',PAYMENT_PROVIDER_EXECUTION_MODE:'development-explicit',STRIPE_SECRET_KEY:'sk_test_fixture',PAYPAL_CLIENT_ID:'fixture',PAYPAL_SECRET:'fixture',PAYPAL_ENV:'sandbox'};
  for(const provider of ['stripe','paypal']){
   const request=new Request('https://localhost/api/checkout-prepare-payment',{method:'POST',body:JSON.stringify({order_id:42,provider})});
   const response=await onRequestPost({request,env});assert.equal(response.status,409);assert.equal((await response.json()).code,'PRINT_PLAN_REVIEW');
  }
  assert.equal(x.writes(),1);
 }
 assert.equal(remote.mock.callCount(),0);
});
test('two administrators cannot overwrite a private plan',async()=>{
 const x=fixture();const result=await Promise.all(Array.from({length:10},()=>x.send('record')));
 assert.equal(x.writes(),10);assert.equal(result.filter(i=>i.recorded).length,1);
 assert.equal(result.filter(i=>i.error==='RECHECK').length,9);
 assert.equal(await verifyCommitment(x.DB,42),true);
});
test('amendment holds checkout and requires distinct approval without altering native amount or lines',async()=>{
 const x=fixture();assert.equal((await x.send('record')).recorded,true);
 const plans=x.plans.map(p=>({...p,delivery:new Date(x.now+4*86400000).toISOString().slice(0,10)}));
 assert.equal((await x.send('amend',{version:0,plans})).record.amendment.state,'proposed');
 assert.equal(await verifyCommitment(x.DB,42),false);
 assert.equal((await x.send('approve',{version:1,plans:undefined})).error,'AMEND_REVIEW');
 assert.equal((await x.send('approve',{version:1,plans:undefined},'second')).record.version,2);
 assert.equal(await verifyCommitment(x.DB,42),true);
 const saved=JSON.parse(x.sql.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').get(prefix+'commitment.42').setting_value);
 assert.equal(saved.history[0].previous.lines[0].delivery,x.plans[0].delivery);
 assert.equal(saved.lines[0].delivery,plans[0].delivery);
 assert.equal(x.sql.prepare('SELECT total_cents FROM orders').get().total_cents,11091);
});
test('amendment rejects external payment handoff, changed native facts and stale or held evidence',async()=>{
 const x=fixture();await x.send('record');
 x.sql.exec("INSERT INTO payments VALUES(1,42,'stripe','pending',NULL,'pi_test',NULL)");
 assert.equal((await x.send('amend',{version:0})).error,'AMEND_REVIEW');
 x.sql.exec("DELETE FROM payments;UPDATE order_items SET sku='CHANGED' WHERE order_item_id=1");
 assert.equal((await x.send('amend',{version:0})).error,'AMEND_REVIEW');
 x.sql.exec("UPDATE order_items SET sku='RING' WHERE order_item_id=1");
 assert.equal((await x.send('amend',{version:0})).record.version,1);
 x.set('rights.maple.r1.mug',{history:[{mode:'hold'}]});
 assert.equal((await x.send('approve',{version:1,plans:undefined},'second')).error,'AMEND_REVIEW');
 assert.equal((await x.send('hold',{version:1,plans:undefined},'second')).record.amendment.state,'held');
 assert.equal(await verifyCommitment(x.DB,42),false);
 x.set('rights.maple.r1.mug',{history:[{mode:'approve'}]});
 assert.equal((await x.send('amend',{version:2})).record.version,3);
 assert.equal((await x.send('approve',{version:1,plans:undefined},'second')).error,'AMEND_REVIEW');
});
test('simultaneous independent amendment approval records exactly once',async()=>{
 const x=fixture();await x.send('record');await x.send('amend',{version:0});
 const results=await Promise.all(Array.from({length:8},()=>x.send('approve',{version:1,plans:undefined},'second')));
 assert.equal(results.filter(r=>r.record?.version===2).length,1);
 assert.equal(results.filter(r=>r.error==='RECHECK'||r.error==='AMEND_REVIEW').length,7);
 const saved=JSON.parse(x.sql.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').get(prefix+'commitment.42').setting_value);
 assert.equal(saved.history.length,1);
 assert.equal(await verifyCommitment(x.DB,42),true);
 assert.equal(x.sql.prepare('SELECT COUNT(*) AS n FROM payments').get().n,0);
});
test('cross-order private allocation prevents aggregate workshop overbooking and supports explicit release',async()=>{
 const x=fixture();await x.send('record');
 // Copy the same exact synthetic native basket into a distinct pending order with distinct line IDs.
 x.sql.exec("INSERT INTO orders(order_id,order_status,payment_status,fulfillment_type,currency,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents) SELECT 43,order_status,payment_status,fulfillment_type,currency,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents FROM orders WHERE order_id=42;INSERT INTO order_items SELECT order_item_id+2,43,product_id,sku,product_name,quantity,unit_price_cents,line_subtotal_cents,requires_shipping FROM order_items WHERE order_id=42;INSERT INTO order_status_history VALUES(43,1,'2026-01-01','pending')");
 const second=x.plans.map(p=>({...p,line:p.line+2}));
 assert.equal((await x.send('record',{orderId:43,plans:second})).recorded,true);
 const read=orderId=>x.send('allocationRead',{orderId,plans:undefined});
 assert.equal((await read(42)).policies.find(p=>p.type==='mug').remaining,2);
 assert.equal((await read(42)).eligible,true);assert.equal((await read(999999999)).eligible,false);
 const results=await Promise.all([x.send('allocate',{version:0,plans:undefined}),x.send('allocate',{orderId:43,version:0,plans:undefined})]);
 assert.equal(results.filter(r=>r.saved).length,1);
 const winner=results[0].saved?42:43,loser=winner===42?43:42;
 assert.equal((await read(winner)).allocation.current,true);
 assert.equal((await read(loser)).eligible,false);
 assert.equal((await x.send('allocate',{orderId:loser,version:1,plans:undefined})).error,'CAPACITY_REVIEW');
 assert.equal((await x.send('releaseAllocation',{orderId:winner,version:1,plans:undefined})).saved,true);
 assert.equal((await x.send('allocate',{orderId:loser,version:2,plans:undefined})).saved,true);
 assert.equal((await read(loser)).policies.find(p=>p.type==='mug').remaining,0);
 x.set('capacity.mug',{available:true,units:1,version:1});
 assert.equal((await read(loser)).allocation.current,false);
 assert.equal((await x.send('releaseAllocation',{orderId:loser,version:3,plans:undefined})).saved,true);
 assert.equal(x.sql.prepare('SELECT COUNT(*) AS n FROM payments').get().n,0);
});
