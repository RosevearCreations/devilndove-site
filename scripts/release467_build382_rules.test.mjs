import test from 'node:test';import assert from 'node:assert/strict';
import {EVENTS,STAGES,eventGuard,positive} from '../functions/api/admin/_lib/commissionRules.js';
test('all source-owned lifecycle decisions have explicit gated requirements',()=>{
 assert.equal(EVENTS.length,7);assert.equal(STAGES.includes('production_in_progress'),true);
 assert.equal(eventGuard('quote_review',{}),'SOURCE_QUOTE_REQUIRED');
 assert.equal(eventGuard('revision_review',{}),'SOURCE_REVISION_REQUIRED');
 assert.equal(eventGuard('deposit_request_review',{}),'SOURCE_PAYMENT_REQUEST_DRAFT_REQUIRED');
 assert.equal(eventGuard('customer_proof_review',{proof:{proof_status:'sent'}}),'CUSTOMER_PROOF_NOT_APPROVED');
 assert.equal(eventGuard('customer_proof_review',{proof:{proof_status:'approved'}}),null);
 assert.equal(eventGuard('handoff_review',{job:{},requestStatus:'new'}),'ACCEPTANCE_AND_JOB_DRAFT_REQUIRED');
 assert.equal(eventGuard('handoff_review',{job:{},requestStatus:'accepted'}),null);
 assert.equal(eventGuard('progress_approval',{activeOrderLink:false,stage:'design_review'}),'ORDER_LINK_AND_PROGRESS_STAGE_REQUIRED');
 assert.equal(eventGuard('progress_approval',{activeOrderLink:true,stage:'production_in_progress'}),'ACTUAL_PRODUCTION_EVIDENCE_REQUIRED');
 assert.equal(eventGuard('progress_approval',{activeOrderLink:true,stage:'production_in_progress',actualEvidence:true}),null);
 assert.equal(eventGuard('progress_approval',{activeOrderLink:true,stage:'secret_internal_notes'}),'ORDER_LINK_AND_PROGRESS_STAGE_REQUIRED');
 assert.equal(positive(-2),0);
});


import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {onRequestGet as progressGet} from '../functions/api/commission-progress.js';
import {onRequestGet as orderGet} from '../functions/api/custom-request-order.js';

test('Build 765 real SQL and customer renderer: bounded approved history, private-link isolation, denial and escaping',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE orders(order_id INTEGER PRIMARY KEY,order_number,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,created_at,updated_at); INSERT INTO orders(order_id,order_number) VALUES(1,'TEST-1'),(2,'TEST-2');");
 db.exec("CREATE TABLE custom_request_order_status_links(custom_request_order_status_link_id INTEGER PRIMARY KEY,custom_request_id,order_id,order_status_token,link_status,customer_email,customer_name,created_by_user_id,created_at,updated_at,order_stage,stage_notes,stage_updated_at,expired_at,voided_at); CREATE TABLE custom_request_commission_events(custom_request_commission_event_id INTEGER PRIMARY KEY,custom_request_id,event_kind,customer_visible,progress_stage,public_progress_message,created_at,internal_note);");
 const link=db.prepare("INSERT INTO custom_request_order_status_links(custom_request_id,order_id,order_status_token,link_status,expired_at,voided_at) VALUES(?,?,?,?,?,?)");
 link.run(1,1,'order_fixturealpha_765','active',null,null);
 link.run(2,2,'order_fixturebravo_765','active',null,null);
 link.run(1,1,'order_fixturevoided_765','void',null,'2026-12-01');
 link.run(1,1,'order_fixtureexpired_765','active','2026-12-01',null);
 link.run(1,99,'order_fixtureorphan_765','active',null,null);
 const event=db.prepare("INSERT INTO custom_request_commission_events(custom_request_id,event_kind,customer_visible,progress_stage,public_progress_message,created_at,internal_note) VALUES(?,?,?,?,?,?,?)");
 event.run(1,'progress_approval',1,'production_planning','Reviewed silver material plan','2026-11-30','PRIVATE_RECIPE');
 for(let i=1;i<=25;i++)event.run(1,'progress_approval',1,'design_review','Approved '+i+(i===25?' <script>unsafe</script>':''),'2026-12-01','NEVER_EXPORT');
 event.run(1,'progress_approval',0,'design_review','HIDDEN_APPROVAL','2026-12-01','NEVER_EXPORT');
 event.run(1,'quote_review',1,'design_review','OTHER_EVENT_KIND','2026-12-01','NEVER_EXPORT');
 event.run(2,'progress_approval',1,'design_review','OTHER_CUSTOMER','2026-12-01','NEVER_EXPORT');
 const writes=[];
 const adapter={prepare(sql){const make=(args)=>({bind:(...values)=>make(values),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>{writes.push(sql);return db.prepare(sql).run(...args);}});return make([]);}};
 const call=(route,token)=>route({request:new Request('https://fixture.invalid/?token='+encodeURIComponent(token)),env:{DB:adapter}});
 try{
  const response=await call(progressGet,'order_fixturealpha_765');
  assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('Referrer-Policy'),'no-referrer');
  const payload=await response.json();
  assert.equal(payload.history.length,20);assert.deepEqual(payload.progress,payload.history[0]);assert.match(payload.progress.message,/Approved 25/);
  assert.equal(payload.history.at(-1).message,'Approved 6');
  assert.ok(payload.history.every(x=>Object.keys(x).sort().join(',')==='approved_at,message,stage'));
  assert.doesNotMatch(JSON.stringify(payload),/NEVER_EXPORT|HIDDEN_APPROVAL|OTHER_EVENT_KIND|OTHER_CUSTOMER/);
  assert.equal((await (await call(progressGet,'order_fixturebravo_765')).json()).history[0].message,'OTHER_CUSTOMER');
  for(const token of ['order_fixturevoided_765','order_fixtureexpired_765','order_fixtureorphan_765','order_fixtureunknown_765'])assert.equal((await call(progressGet,token)).status,404);
  assert.equal((await call(progressGet,'invalid')).status,400);
  assert.equal(writes.length,0,'progress API must be read only');
  const orderResponse=await call(orderGet,'order_fixturealpha_765');assert.equal(orderResponse.status,200);
  const order=await orderResponse.json();assert.deepEqual(order.commission_progress_history,payload.history);assert.deepEqual(order.commission_progress,payload.progress);assert.equal(order.commission_progress_history_available,true);
  const timeline=order.creation_timeline;assert.equal(timeline.available,true);assert.equal(timeline.completion_certified,false);assert.equal(timeline.milestones.length,7);
  assert.equal(timeline.milestones.find(m=>m.key==='production_planning').message,'Reviewed silver material plan');
  assert.equal(timeline.milestones.find(m=>m.key==='production_in_progress').state,'not_yet_reported');
  assert.equal(timeline.milestones.find(m=>m.key==='fulfillment_preparation').state,'not_yet_reported');
  assert.doesNotMatch(JSON.stringify(timeline),/PRIVATE_RECIPE|NEVER_EXPORT|OTHER_CUSTOMER|HIDDEN_APPROVAL/);
  assert.equal(writes.length,1);assert.match(writes[0],/^UPDATE custom_request_order_status_links/);
  assert.equal((await call(orderGet,'order_fixturevoided_765')).status,404);
  const code=readFileSync(new URL('../public/js/custom-request-order-status.js',import.meta.url),'utf8');
  assert.equal(code,readFileSync(new URL('../custom-request-order-status.js',import.meta.url),'utf8'));
  const render=async(data)=>{
    let load;const mount={innerHTML:''};
    runInNewContext(code,{document:{getElementById:()=>mount,addEventListener:(_,callback)=>{load=callback;}},window:{location:{search:'?token=order_fixturealpha_765'}},URLSearchParams,fetch:async()=>({ok:true,json:async()=>data})});
    load();await new Promise(resolve=>setImmediate(resolve));return mount.innerHTML;
  };
  const html=await render(order);
  assert.match(html,/From raw materials to your finished creation/);assert.match(html,/Reviewed silver material plan/);assert.match(html,/Not yet reported by the workshop/);
  assert.match(html,/Workshop-approved updates/);assert.match(html,/Approved 25 &lt;script&gt;unsafe&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>unsafe|NEVER_EXPORT|HIDDEN_APPROVAL|OTHER_CUSTOMER/);
  assert.match(await render({...order,commission_progress_history_available:false,commission_progress_history:[]}),/Reviewed updates are temporarily unavailable/);
  db.exec('DROP TABLE custom_request_commission_events');
  const degraded=await (await call(orderGet,'order_fixturealpha_765')).json();assert.equal(degraded.commission_progress_history_available,false);assert.deepEqual(degraded.commission_progress_history,[]);assert.equal(degraded.creation_timeline.available,false);
 }finally{db.close();}
});
