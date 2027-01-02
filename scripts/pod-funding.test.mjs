import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {onRequest} from '../functions/api/admin/workshop-capacity.js';
const prefix='site.admin.printing.v1.',source='maple.r1.mug',variant='printify/41/5/8/91';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value TEXT,is_public INTEGER,updated_by_user_id INTEGER,updated_at TEXT);
 CREATE TABLE orders(order_id INTEGER PRIMARY KEY,order_status,payment_status,currency,subtotal_cents,shipping_cents,tax_cents,discount_cents,total_cents);
 CREATE TABLE order_items(order_item_id INTEGER PRIMARY KEY,order_id,product_id,sku,quantity,unit_price_cents,line_subtotal_cents,requires_shipping);
 CREATE TABLE payments(payment_id INTEGER PRIMARY KEY,order_id,payment_status,amount_cents,currency,paid_at);
 INSERT INTO payments VALUES(10,7,'paid',7571,'CAD','2026-01-01 12:00:00');
 CREATE TABLE order_status_history(order_id,history_id,created_at,new_status);
 INSERT INTO orders VALUES(7,'paid','paid','CAD',6000,700,871,0,7571);
 INSERT INTO order_items VALUES(1,7,42,'MUG',2,3000,6000,1);
 INSERT INTO order_status_history VALUES(7,1,'2026-01-01','paid');`);
 let writes=0;
 const DB={prepare:q=>({bind:(...args)=>({first:async()=>q.includes('FROM sessions')?{user_id:Number(args[0]),is_active:1,role:'admin'}:sql.prepare(q).get(...args),
  all:async()=>({results:sql.prepare(q).all(...args)}),run:async()=>{writes++;return {meta:sql.prepare(q).run(...args)}}})})};
 const now=Date.now(),set=(key,value)=>sql.prepare('INSERT OR REPLACE INTO app_settings VALUES(?,?,0,9,CURRENT_TIMESTAMP)').run(prefix+key,JSON.stringify(value));
 const area={position:'front',decoration:'sublimation',width:1200,height:800};
 const proof={area:'front',areaProof:{...area,revision:1},design:'maple',revision:'r1',type:'mug',route:'printify',variant,variantRevision:1,at:now,price:3000,dispatchAllowed:false,due:2814,
  plan:{templateW:1200,templateH:800,qty:2,image:'a'.repeat(64),shippingPaid:700,tax:871,packaging:0,handling:0,feeBps:300,fixed:30,margin:1500,minimum:200}};
 // USD 2×$7 + $4.00 shipping + $1.50 extra + $0.60 tax = $20.10, ×1.40 CAD.
 const catalog={areas:[area],row:{status:'STAGED',key:variant,revision:1,observedAt:now},shipping:{country:'CA',currency:'USD',first:400,additional:150}};
 const match={...proof,product:42,sku:'MUG',units:2,reviewedAt:now,print:proof.plan.image,actor:9};
 set('proof.'+source,proof);set('match.'+source,match);set('catalogue.'+variant,catalog);set('rights.'+source,{history:[{mode:'approve',actor:10}]});
 const entries=[{line:1,source,unitCost:700,supplierTax:60,fxMicros:1400000,quoteAt:now,fxAt:now}];
 async function send(mode,extra={},actor=7){
  const body=JSON.stringify({action:'funding',mode,orderId:7,...(['estimate','propose','replace'].includes(mode)?{entries,budget:3000}:{}),...extra});
  const request=new Request('https://test.invalid/api/admin/workshop-capacity',{method:'POST',body,headers:{Origin:'https://test.invalid',Cookie:'dd_auth_token='+actor,'Content-Type':'application/json','Content-Length':String(body.length)}});
  const response=await onRequest({request,env:{DB}});
  const result=await response.json();assert.equal(result.dispatchAllowed,false);return result;
 }
 return {sql,send,set,proof,match,catalog,entries,writes:()=>writes};
}
test('supplier funding records a declared budget, refuses same actor and preserves review history',async()=>{
 const x=fixture();
 const estimate=await x.send('estimate',{budget:2500});
 assert.equal(estimate.review.total,2814);assert.equal(estimate.review.shortfall,314);
 assert.equal(x.writes(),0);
 assert.equal((await x.send('propose',{budget:2500})).error,'FUNDING_SHORTFALL');
 const p=await x.send('propose');assert.equal(p.saved,true);assert.equal(p.fundsReserved,false);
 assert.equal((await x.send('approve',{version:0},7)).error,'APPROVAL_REVIEW');
 assert.equal((await x.send('approve',{version:0},8)).state,'approve');
 assert.equal((await x.send('hold',{version:0},7)).error,'RELOAD');
 assert.equal((await x.send('hold',{version:1},7)).state,'hold');
 assert.equal((await x.send('replace',{version:2,budget:3200},7)).revision,2);
 assert.equal((await x.send('approve',{version:0},8)).error,'RELOAD');
 assert.equal((await x.send('approve',{version:101},8)).state,'approve');
 assert.equal(x.sql.prepare('SELECT payment_status FROM orders').get().payment_status,'paid');
});
test('supplier approval fails on stale FX, wrong lines, mismatched quote, insufficient settlement, rights or catalogue',async()=>{
 const x=fixture();
 for(const patch of [{line:2},{unitCost:701},{fxMicros:1300000},{quoteAt:Date.now()-86400001},{source:'wrong.r1.mug'},{supplierTax:100}]){
  assert.equal((await x.send('propose',{entries:[{...x.entries[0],...patch}]})).error,'FUNDING_REVIEW');
 }
 assert.equal((await x.send('propose')).saved,true);
 x.set('rights.'+source,{history:[{mode:'approve'},{mode:'hold'}]});
 assert.equal((await x.send('approve',{version:0},8)).error,'APPROVAL_REVIEW');
 x.set('rights.'+source,{history:[{mode:'approve'}]});
 x.sql.exec("update orders set payment_status='refunded'");
 assert.equal((await x.send('read')).current,false);
 assert.equal((await x.send('approve',{version:0},8)).error,'APPROVAL_REVIEW');
});
test('duplicate proposals and concurrent reviews cannot authorize a supplier',async()=>{
 const x=fixture(),results=await Promise.all(Array.from({length:10},()=>x.send('propose')));
 assert.equal(results.filter(r=>r.saved).length,1);
 const approvals=await Promise.all(Array.from({length:8},()=>x.send('approve',{version:0},8)));
 assert.equal(approvals.filter(r=>r.saved).length,1);
 assert.equal((await x.send('read')).routingApproved,false);
});
test('funding dashboard pages private projected summaries without accepting arbitrary cursors or mutating records',async()=>{
 const x=fixture(),p=await x.send('propose');
 assert.equal(p.saved,true);
 const record=JSON.parse(x.sql.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').get(prefix+'funding.7').setting_value);
 for(let i=11;i<22;i++)x.set('funding.'+i,{...record,at:Date.now()-86400001,actor:99,history:[{mode:'hold',actor:98}]});
 x.sql.prepare('UPDATE app_settings SET is_public=1 WHERE setting_key=?').run(prefix+'funding.12');
 const writes=x.writes(),seen=[];
 let after='';
 do{
  const result=await x.send('board',{after,orderId:undefined});
  assert.ok(result.records.length<=4);
  for(const row of result.records){
   seen.push(row.orderId);assert.deepEqual(Object.keys(row).sort(),['budget','due','expired','orderId','shortfall','state']);
   assert.equal(row.expired,row.orderId!==7);assert.equal(row.state,row.orderId===7?'proposed':'hold');
  }
  after=result.next;
 }while(after);
 assert.equal(seen.length,11);assert.equal(new Set(seen).size,11);assert.ok(!seen.includes(12));
 assert.equal((await x.send('board',{after:'../',orderId:undefined})).error,'INPUT');
 assert.equal(x.writes(),writes);
});
test('supplier funding refuses uncertain, refunded, missing, wrong-currency or mismatched canonical payment records',async()=>{
 for(const sql of ["DELETE FROM payments","UPDATE payments SET payment_status='refunded'","UPDATE payments SET payment_status='pending'","UPDATE payments SET paid_at=NULL","UPDATE payments SET currency='USD'","UPDATE payments SET amount_cents=7500","INSERT INTO payments VALUES(11,7,'paid',7571,'CAD','2026-01-01 00:00:00')","INSERT INTO payments VALUES(11,7,'pending',10,'CAD',NULL)"]){
  const x=fixture();x.sql.exec(sql);
  assert.equal((await x.send('estimate')).error,'FUNDING_REVIEW');
  assert.equal((await x.send('propose')).error,'FUNDING_REVIEW');
  assert.equal(x.writes(),0);
 }
 const x=fixture();x.sql.exec("UPDATE payments SET amount_cents=7000;INSERT INTO payments VALUES(11,7,'captured',571,'CAD','2026-01-01 00:00:00');INSERT INTO payments VALUES(12,7,'failed',7571,'CAD',NULL)");
 assert.equal((await x.send('propose')).saved,true);
 x.sql.exec("UPDATE payments SET paid_at='2026-01-02 00:00:00' WHERE payment_id=11");
 assert.equal((await x.send('read')).current,false);
 assert.equal((await x.send('approve',{version:0},8)).error,'APPROVAL_REVIEW');
});

test('supplier funding fails closed when print-area evidence is absent or changed',async()=>{
 const x=fixture(),area=x.catalog.areas[0];
 assert.equal((await x.send('estimate')).review.total,2814);
 x.set('catalogue.'+variant,{...x.catalog,areas:[{...area,width:1201}]});
 assert.equal((await x.send('estimate')).error,'FUNDING_REVIEW');
 x.set('catalogue.'+variant,x.catalog);x.set('proof.'+source,{...x.proof,areaProof:null});
 assert.equal((await x.send('propose')).error,'FUNDING_REVIEW');
 assert.equal(x.writes(),0);
});

test('receipt approval requires a real nonfuture UTC or zoned payment timestamp',async()=>{
 for(const time of ['not-a-date','2026-02-30 00:00:00','2026-01-01T00:00:00','2026-01-01','2026-01-01 24:00:00','2026-01-01T00:00:00+99:99',new Date(Date.now()+86400000).toISOString()]){
  const x=fixture();x.sql.prepare('UPDATE payments SET paid_at=?').run(time);
  assert.equal((await x.send('estimate')).error,'FUNDING_REVIEW',time);
  assert.equal((await x.send('propose')).error,'FUNDING_REVIEW',time);
  assert.equal(x.writes(),0);
 }
 for(const time of ['2026-01-01 12:00:00','2026-01-01T12:00:00Z','2026-01-01T12:00:00.123-05:00']){
  const x=fixture();x.sql.prepare('UPDATE payments SET paid_at=?').run(time);
  assert.equal((await x.send('propose')).saved,true,time);
  x.sql.prepare('UPDATE payments SET paid_at=?').run('invalid');
  assert.equal((await x.send('read')).current,false);
  assert.equal((await x.send('approve',{version:0},8)).error,'APPROVAL_REVIEW');
 }
});
