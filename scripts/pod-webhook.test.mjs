import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {verifyPrintifyEvent,recordPrintifyEvent,reviewPrintifyReceipt} from './pod-webhook.mjs';
const secret='synthetic-webhook-secret-only',shopId=41;
const providerOrder='a'.repeat(24),providerLine='b'.repeat(24),eventId='11111111-2222-3333-4444-555555555555';
const now=Date.now(),fixture={id:eventId,type:'order:shipment:created',created_at:new Date(now).toISOString(),
 resource:{id:providerOrder,type:'order',data:{shop_id:shopId,line_item_ids:[providerLine],carrier:{tracking_number:'SYNTHETIC-TRACK'},customer:{name:'SYNTHETIC-PRIVATE'}}}};
async function request(event=fixture,patch={},key=secret){
 const body=JSON.stringify(event),bytes=new TextEncoder().encode(body),h=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Buffer.from(await crypto.subtle.sign('HMAC',h,bytes)).toString('hex');
 return new Request('https://example.invalid/fixture',{method:'POST',body,headers:{'Content-Type':'application/json','Content-Length':String(bytes.length),'X-Pfy-Signature':'sha256='+signature,...patch}});
}
function dbFixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value TEXT,is_public INTEGER,updated_at TEXT)');
 const DB={prepare:q=>({bind:(...v)=>({first:async()=>sql.prepare(q).get(...v),all:async()=>({results:sql.prepare(q).all(...v)}),run:async()=>({meta:sql.prepare(q).run(...v)})})})};
 const map={shopId,providerOrder,orderId:7,lines:[{providerLine,line:1}],dispatchAllowed:false};
 const insert=()=>sql.prepare("INSERT INTO app_settings VALUES(?,?,0,CURRENT_TIMESTAMP)").run('site.admin.printing.v1.supplier-order.'+providerOrder,JSON.stringify(map));
 return {sql,DB,insert};
}
test('verify precise raw signature, shop, origin event time and allowed topic without exposing payload PII',async()=>{
 const result=await verifyPrintifyEvent(await request(),secret,shopId,now);assert.equal(result.ok,true);
 assert.deepEqual(result.event.lines,[providerLine]);assert.ok(!JSON.stringify(result).includes('SYNTHETIC-PRIVATE'));assert.ok(!JSON.stringify(result).includes('SYNTHETIC-TRACK'));
 assert.equal((await verifyPrintifyEvent(await request(fixture,{},'different-test-secret'),secret,shopId,now)).error,'SIGNATURE');
 assert.equal((await verifyPrintifyEvent(await request(fixture,{'X-Pfy-Signature':'sha256='+'0'.repeat(64)}),secret,shopId,now)).error,'SIGNATURE');
 assert.equal((await verifyPrintifyEvent(await request(),secret,42,now)).error,'EVENT_REVIEW');
 assert.equal((await verifyPrintifyEvent(await request(),secret,shopId,now+4*86400000)).error,'EVENT_REVIEW');
 assert.equal((await verifyPrintifyEvent(await request(),secret,shopId,now-360000)).error,'EVENT_REVIEW');
 assert.equal((await verifyPrintifyEvent(await request({...fixture,type:'product:created'}),secret,shopId,now)).error,'EVENT_REVIEW');
 assert.equal((await verifyPrintifyEvent(await request(fixture,{'Content-Length':'1'}),secret,shopId,now)).error,'SIZE');
});
test('signed receipt requires exact private mapping and de-duplicates races without native order transition',async()=>{
 const x=dbFixture();
 assert.equal((await recordPrintifyEvent(x.DB,await request(),secret,shopId,now)).error,'MAPPING_REQUIRED');
 x.insert();
 const results=await Promise.all(Array.from({length:8},async()=>recordPrintifyEvent(x.DB,await request(),secret,shopId,now)));
 assert.equal(results.filter(r=>r.recorded).length,1);assert.equal(results.filter(r=>r.duplicate).length,7);
 assert.ok(results.every(r=>r.dispatchAllowed===false));
 const receipt=JSON.parse(x.sql.prepare("SELECT setting_value FROM app_settings WHERE setting_key LIKE '%supplier-event.%'").get().setting_value);
 assert.deepEqual(receipt.lines,[1]);assert.equal(receipt.state,'REVIEW_ONLY');assert.equal(receipt.orderId,7);
 assert.ok(!JSON.stringify(receipt).includes('SYNTHETIC-PRIVATE'));assert.ok(!JSON.stringify(receipt).includes('SYNTHETIC-TRACK'));
 const changed={...fixture,type:'order:refunded'};
 assert.equal((await recordPrintifyEvent(x.DB,await request(changed),secret,shopId,now)).error,'EVENT_CONFLICT');
 const wrong={...fixture,id:'11111111-2222-3333-4444-555555555556',resource:{...fixture.resource,data:{shop_id:shopId,line_item_ids:['c'.repeat(24)]}}};
 assert.equal((await recordPrintifyEvent(x.DB,await request(wrong),secret,shopId,now)).error,'LINE_REVIEW');
 const delivered={...fixture,id:'11111111-2222-3333-4444-555555555557',type:'order:shipment:delivered'};
 assert.equal((await recordPrintifyEvent(x.DB,await request(delivered),secret,shopId,now)).recorded,true);
 const next=JSON.parse(x.sql.prepare("SELECT setting_value FROM app_settings WHERE setting_key LIKE '%555555555557'").get().setting_value);
 assert.deepEqual(next.lines,[]); // no inferred quantity or line attribution for delivery.
});

test('exact signed receipt review is private, bound to native lines and never returns provider or raw data',async()=>{
 const x=dbFixture();x.insert();
 x.sql.exec('CREATE TABLE orders(order_id INTEGER PRIMARY KEY);CREATE TABLE order_items(order_item_id INTEGER PRIMARY KEY,order_id INTEGER);INSERT INTO orders VALUES(7);INSERT INTO order_items VALUES(1,7)');
 await recordPrintifyEvent(x.DB,await request(),secret,shopId,now);
 const review=(orderId=7,extra={})=>reviewPrintifyReceipt({db:x.DB,input:{action:'tracking',mode:'receipt',orderId,eventId,...extra},reply:(body,status)=>({...body,status})});
 const result=await review();assert.equal(result.current,true);assert.deepEqual(result.lines,[1]);assert.equal(result.dispatchAllowed,false);
 assert.ok(!JSON.stringify(result).includes(providerOrder));assert.ok(!JSON.stringify(result).includes('SYNTHETIC'));
 assert.equal((await review(8)).status,404);assert.equal((await review(7,{unexpected:true})).status,400);assert.equal((await review(7,{eventId:[eventId]})).status,400);
 assert.ok(!('shopId' in result));
 x.sql.exec('DELETE FROM order_items');assert.equal((await review()).current,false);
});

test('receipt review and duplicate recognition bind the exact provider to native mapping, not only the order',async()=>{
 const x=dbFixture();x.insert();
 x.sql.exec('CREATE TABLE orders(order_id INTEGER PRIMARY KEY);CREATE TABLE order_items(order_item_id INTEGER PRIMARY KEY,order_id INTEGER);INSERT INTO orders VALUES(7);INSERT INTO order_items VALUES(1,7),(2,7)');
 const key='site.admin.printing.v1.supplier-order.'+providerOrder;
 const set=lines=>x.sql.prepare('UPDATE app_settings SET setting_value=? WHERE setting_key=?').run(JSON.stringify({shopId,providerOrder,orderId:7,lines,dispatchAllowed:false}),key);
 const lines=[{providerLine,line:1},{providerLine:'c'.repeat(24),line:2}];
 set(lines);assert.equal((await recordPrintifyEvent(x.DB,await request(),secret,shopId,now)).recorded,true);
 const review=()=>reviewPrintifyReceipt({db:x.DB,input:{action:'tracking',mode:'receipt',orderId:7,eventId},reply:body=>body});
 set([...lines].reverse());assert.equal((await review()).current,true);
 assert.equal((await recordPrintifyEvent(x.DB,await request(),secret,shopId,now)).duplicate,true);
 set([{providerLine,line:2},{providerLine:'c'.repeat(24),line:1}]);
 assert.equal((await review()).current,false);
 assert.equal((await recordPrintifyEvent(x.DB,await request(),secret,shopId,now)).error,'EVENT_CONFLICT');
 set(lines);
 const prior=x.sql.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE '%supplier-event.%'").get();
 const receipt=JSON.parse(prior.setting_value);delete receipt.mappingDigest;
 x.sql.prepare('UPDATE app_settings SET setting_value=? WHERE setting_key=?').run(JSON.stringify(receipt),prior.setting_key);
 assert.equal((await review()).current,false);
 assert.equal((await recordPrintifyEvent(x.DB,await request(),secret,shopId,now)).error,'EVENT_CONFLICT');
 assert.equal(x.sql.prepare('SELECT COUNT(*) AS n FROM app_settings').get().n,2);
});
test('supplier webhook body rejects excessive chunks before signature parsing',async()=>{
 let chunks=0;
 const stream=new ReadableStream({pull(c){if(chunks++<4100)c.enqueue(new Uint8Array(0));else{c.enqueue(Uint8Array.of(0));c.close()}}});
 const req=new Request('https://example.invalid/fixture',{method:'POST',duplex:'half',body:stream,
  headers:{'Content-Type':'application/json','Content-Length':'1','X-Pfy-Signature':'sha256='+'0'.repeat(64)}});
 assert.equal((await verifyPrintifyEvent(req,secret,shopId,now)).error,'SIZE');
});

test('signed event rejects coerced IDs and impossible wall-clock timestamps',async()=>{
 for(const value of [[eventId],{id:eventId},null]){
  assert.equal((await verifyPrintifyEvent(await request({...fixture,id:value}),secret,shopId,now)).error,'EVENT_REVIEW');
 }
 const reference=Date.parse('2026-03-01T12:00:00Z');
 for(const created_at of ['2026-02-30T12:00:00Z','2026-02-28T24:00:00Z','2026-03-01T12:00:00','2026-03-01T12:00:00+99:00']){
  assert.equal((await verifyPrintifyEvent(await request({...fixture,created_at}),secret,shopId,reference)).error,'EVENT_REVIEW');
 }
 for(const created_at of ['2026-03-01T12:00:00Z','2026-03-01T07:00:00-05:00','2026-03-01 12:00:00.000Z']){
  const verified=await verifyPrintifyEvent(await request({...fixture,created_at}),secret,shopId,reference);
  assert.equal(verified.ok,true);assert.equal(verified.event.at,reference);
 }
});
