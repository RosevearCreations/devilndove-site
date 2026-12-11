import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {STAGES,QA,PURPOSES,POLICY,normalizeWorkshopReview,assertSourceEvent,decodeJournal}
  from '../functions/api/_lib/workshopLifecycle657.mjs';
import {onRequestGet,onRequestPost} from '../functions/api/admin/workshop-production-657.js';
import {moduleKeyForPath,MODULE_KEYS} from '../functions/api/_lib/appModuleRoutes.js';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const endpoint='https://devilndove.com/api/admin/workshop-production-657';
const proj={creative_work_project_id:17,project_key:'CP-ACTUAL17',project_title:'Private silver casting experiment',
 project_type:'maker_project',project_status:'in_progress',privacy_status:'internal',rights_status:'needs_review',
 product_id:null,summary:'We are experimenting with a small cast.',started_at:'2026-11-08',completed_at:null,
 updated_at:'2026-11-09 10:00:00'};
const events=[{creative_work_event_id:71,event_type:'result',event_title:'Actual silver pour result',
 event_notes:'Real recorded casting inspection',occurred_at:'2026-11-09 12:00:00',entry_status:'active'},
 {creative_work_event_id:70,event_type:'lesson',event_title:'Learning from the wax',event_notes:'Actual lesson observed',
 occurred_at:'2026-11-09 11:00:00',entry_status:'active'},
 {creative_work_event_id:69,event_type:'mistake',event_title:'Broken casting seam',event_notes:'Real failed cast',
 occurred_at:'2026-11-09 10:30:00',entry_status:'active'}];
const outputs=[{creative_work_output_id:11,output_key:'cast',output_label:'Sample cast',output_status:'planned',
 approval_status:'needs_review',updated_at:'2026-11-09 10:00:00'}];
function db(){const docs=new Map(),audit=[];let writes=0,conflict=false,auditFailure=false;
 const state={project:{...proj},events:events.map(e=>({...e})),outputs:outputs.map(o=>({...o})),docs,audit,
   get writes(){return writes},set conflict(v){conflict=v},set auditFailure(v){auditFailure=v},prepare(sql){return{bind(...args){return{
     async first(){
       if(sql.includes('FROM creative_work_projects')&&sql.includes('LIMIT 1'))
         return Number(args[0])===state.project.creative_work_project_id&&state.project.project_status!=='archived'?{...state.project}:null;
       if(sql.includes('COUNT(*) AS event_count'))return {event_count:state.events.filter(e=>e.entry_status==='active').length};
       if(sql.includes('FROM app_settings')){const data=docs.get(args[0]);return data?{setting_value:data,is_public:0}:null;}
       throw Error('Unmocked source first: '+sql.slice(0,80));
     },
     async all(){
       if(sql.includes('FROM creative_work_projects')&&sql.includes('LIMIT 80'))
         return {results:state.project.project_status==='archived'?[]:[{...state.project}]};
       if(sql.includes('FROM admin_action_audit'))return {results:audit.filter(a=>a[3]===String(args[0])).map(a=>({actor_user_id:a[0],action_type:a[1],details_json:a[6]}))};
       if(sql.includes('FROM creative_work_events'))return {results:state.events.filter(e=>e.entry_status==='active').slice(0,40)};
       if(sql.includes('FROM creative_work_outputs'))return {results:state.outputs.slice(0,40)};
       throw Error('Unmocked source all: '+sql.slice(0,80));
     },
     async run(){
       if(sql.includes('INSERT INTO admin_action_audit')){if(auditFailure)throw Error('Injected audit storage outage');audit.push(args);return {meta:{changes:1}};}
       writes++;if(conflict)return {meta:{changes:0}};
       if(sql.includes('INSERT INTO app_settings')){if(docs.has(args[0]))return {meta:{changes:0}};
         docs.set(args[0],args[1]);return {meta:{changes:1}};}
       if(sql.includes('UPDATE app_settings')){if(docs.get(args[2])!==args[3])return {meta:{changes:0}};
         docs.set(args[2],args[0]);return {meta:{changes:1}};}
       throw Error('Unexpected real source write: '+sql.slice(0,80));
     }
   };},async all(){return this.bind().all();}};}};
 return state;
}
function ctx(source,{actor=7,role='admin',allowed=true,active=1,method='GET',body=null,origin=true,query=''}={}){
 const headers=body===null?{}:{'Content-Type':'application/json',...(origin?{'Origin':'https://devilndove.com'}:{})};
 return {env:{DB:source},data:{ddModuleAccess:{allowed,user:{user_id:actor,role,is_active:active}}},
  request:new Request(endpoint+query,{method,headers,...(body===null?{}:{body:JSON.stringify(body)})})};
}
const review=(revision,extra={})=>({action:'record_review',project_id:17,expected_source_revision:revision,
 stage:'qa_review',progress_percent:85,purpose:'private_experiment',qa_decision:'passed',source_event_id:71,
 observed_at:new Date().toISOString(),review_note:'I personally inspected the actual result of the private casting test.',
 personally_observed:true,owner_confirmation:true,expected_version:0,request_key:crypto.randomUUID(),...extra});
async function current(source){return (await (await onRequestGet(ctx(source,{query:'?project_id=17'}))).json());}

test('657 defines private maker outcomes while withholding any automatic stock, sale or source completion',()=>{
 assert.ok(STAGES.includes('finished_private')&&STAGES.includes('rework')&&STAGES.includes('salvage'));
 assert.ok(QA.includes('failed')&&QA.includes('not_applicable'));
 assert.ok(PURPOSES.includes('personal_learning'));assert.equal(POLICY.projectStatusMutation,false);
 assert.equal(POLICY.productMutation,false);assert.equal(POLICY.inventoryMutation,false);
 assert.equal(POLICY.publishToMasterShell,false);assert.equal(POLICY.verifiedProductionCompletion,false);
});
test('657 rejects invented QA completion, future dates, weak review, 100% without supported finish and injected fields',()=>{
 const good=review('a'.repeat(64));
 for(const patch of [{expected_source_revision:'invented'},{source_event_id:0},{progress_percent:100},
   {stage:'completed',progress_percent:100,qa_decision:'not_reviewed'},
   {purpose:'sale_candidate',qa_decision:'not_applicable'},
   {personally_observed:false},{owner_confirmation:false},{project_id:-1},
   {review_note:'not observed'},{observed_at:'2099-01-01T00:00:00.000Z'},
   {buyer_email:'please leak'}])assert.throws(()=>normalizeWorkshopReview({...good,...patch}));
});
test('657 restricts observed QA types and rejects voided or cross-project missing source events',()=>{
 const pass=review('a'.repeat(64)),e=events.map(x=>({...x}));
 assert.equal(assertSourceEvent(pass,e).creative_work_event_id,71);
 assert.throws(()=>assertSourceEvent({...pass,source_event_id:69},e));
 assert.throws(()=>assertSourceEvent({...pass,source_event_id:71},e.map(x=>({...x,entry_status:'voided'}))));
 assert.throws(()=>assertSourceEvent({...pass,source_event_id:222},e));
 assert.equal(assertSourceEvent({...pass,qa_decision:'failed',source_event_id:69},e).event_type,'mistake');
});
test('657 source-private journal rejects externally certified or publicly exposed receipts',()=>{
 assert.throws(()=>decodeJournal({is_public:1,setting_value:JSON.stringify({schema:657,version:1,receipts:[]})}));
 const receipt={receipt_id:crypto.randomUUID(),request_key:crypto.randomUUID(),actor_user_id:7,
   stage:'making',qa_decision:'not_reviewed',independently_verified:true,product_or_stock_changed:false};
 assert.throws(()=>decodeJournal({is_public:0,setting_value:JSON.stringify({schema:657,version:1,receipts:[receipt]})}));
});
test('657 denies unverified/disabled Admin and cross-origin writes before D1 mutation',async()=>{
 const source=db(),body=review('a'.repeat(64));
 for(const denied of [{allowed:false},{role:'customer'},{active:0}]){
   assert.equal((await onRequestGet(ctx(source,denied))).status,401);
   assert.equal((await onRequestPost(ctx(source,{...denied,method:'POST',body}))).status,401);
 }
 assert.equal((await onRequestPost(ctx(source,{method:'POST',body,origin:false}))).status,403);
 assert.equal(source.writes,0);
});
test('657 explicitly reads only real, non-archived projects and their bounded canonical timeline and outputs',async()=>{
 const source=db(),list=await (await onRequestGet(ctx(source))).json();
 assert.equal(list.projects[0].creative_work_project_id,17);
 const details=await current(source);assert.equal(details.project.project_key,'CP-ACTUAL17');
 assert.equal(details.events.length,3);assert.equal(details.outputs.length,1);
 assert.equal(details.version,0);assert.equal(details.master_completion_percent,null);
 assert.equal(details.policy.autoSaleConversion,false);assert.equal(source.writes,0);
 source.project.project_status='archived';assert.equal((await onRequestGet(ctx(source,{query:'?project_id=17'}))).status,404);
});
test('657 real result produces one persisted, source-linked QA owner receipt; original source remains untouched',async()=>{
 const source=db(),originalStatus=source.project.project_status,revision=(await current(source)).source_revision;
 const body=review(revision),r=await onRequestPost(ctx(source,{method:'POST',body})),data=await r.json();
 assert.equal(r.status,200);assert.equal(data.saved,true);assert.equal(data.source_current,true);
 assert.equal(data.receipt.canonical_project_status,'in_progress');
 assert.equal(data.receipt.source_event_type,'result');assert.equal(data.receipt.independently_verified,false);
 assert.equal(data.receipt.product_or_stock_changed,false);assert.equal(source.project.project_status,originalStatus);
 assert.equal(source.writes,1);assert.equal(source.audit.length,1);
 assert.ok(source.docs.has('site.admin.workshop_production.v657.17'));
 const again=await current(source);assert.equal(again.version,1);
 assert.equal(again.current_owner_review.receipt_id,data.receipt.receipt_id);
});
test('657 private learning may finish at 100% without sale, Product or formal commercial QA',async()=>{
 const source=db(),revision=(await current(source)).source_revision;
 const body=review(revision,{stage:'finished_private',progress_percent:100,purpose:'personal_learning',
   qa_decision:'not_applicable',source_event_id:70});
 const response=await onRequestPost(ctx(source,{method:'POST',body}));
 assert.equal(response.status,200);const data=await response.json();
 assert.equal(data.receipt.stage,'finished_private');assert.equal(data.receipt.source_event_type,'lesson');
 assert.equal(data.original_project_status_updated,false);assert.equal(source.project.product_id,null);
});
test('657 cannot claim a terminal workshop review while canonical project is still an unstarted idea',async()=>{
 const source=db();source.project.project_status='idea';
 const revision=(await current(source)).source_revision;
 const body=review(revision,{stage:'finished_private',progress_percent:100,
   purpose:'personal_learning',qa_decision:'not_applicable',source_event_id:70});
 const response=await onRequestPost(ctx(source,{method:'POST',body}));
 assert.equal(response.status,409);assert.equal((await response.json()).code,'CANONICAL_STAGE_HOLD');
 assert.equal(source.writes,0);
});
test('657 supports genuine failed/rework/salvage decisions without stock or automatic sale',async()=>{
 const source=db(),revision=(await current(source)).source_revision;
 assert.equal((await onRequestPost(ctx(source,{method:'POST',body:review(revision,{stage:'rework',
   qa_decision:'rework_required',source_event_id:69,progress_percent:40})}))).status,200);
 const next=await current(source);
 assert.equal((await onRequestPost(ctx(source,{method:'POST',body:review(next.source_revision,{stage:'salvage',
   qa_decision:'salvage_review',source_event_id:69,progress_percent:45,expected_version:next.version})}))).status,200);
 const history=(await current(source)).review_history;assert.equal(history.length,2);
 assert.equal(history[0].stage,'salvage');assert.equal(source.writes,2);
});
test('657 original-request idempotency, conflicting reuse, concurrent CAS, source drift all fail closed',async()=>{
 const source=db(),revision=(await current(source)).source_revision,body=review(revision);
 await onRequestPost(ctx(source,{method:'POST',body}));
 const repeat=await (await onRequestPost(ctx(source,{method:'POST',body}))).json();
 assert.equal(repeat.replayed,true);assert.equal(source.writes,1);
 assert.equal((await onRequestPost(ctx(source,{method:'POST',body:{...body,review_note:'This changed the original owner QA evidence statement significantly.'}}))).status,409);
 assert.equal((await onRequestPost(ctx(source,{method:'POST',body:review(revision)}))).status,409);
 source.project.updated_at='2026-11-09 13:05:01';
 assert.equal((await (await onRequestPost(ctx(source,{method:'POST',body:review(revision,{expected_version:1})}))).json()).code,'SOURCE_DRIFT');
});
test('657 shares one private per-project journal between authorized shop Admins, but no public exposure',async()=>{
 const source=db(),revision=(await current(source)).source_revision,body=review(revision);
 await onRequestPost(ctx(source,{actor:7,method:'POST',body}));
 const view=await (await onRequestGet(ctx(source,{actor:8,query:'?project_id=17'}))).json();
 assert.equal(view.review_history[0].actor_user_id,7);assert.equal(view.version,1);
 const receipt=await (await onRequestGet(ctx(source,{actor:8,query:'?project_id=17&request_key='+body.request_key}))).json();
 assert.equal(receipt.found,true);assert.equal(source.writes,1);
 source.project.project_status='archived';
 const original=await (await onRequestGet(ctx(source,{actor:8,query:'?project_id=17&request_key='+body.request_key}))).json();
 assert.equal(original.found,true,'Original uncertain review receipt remains recoverable even after project archive.');
});
test('657 rejects concurrent protected journal write without silently overwriting source',async()=>{
 const source=db(),revision=(await current(source)).source_revision;source.conflict=true;
 const r=await onRequestPost(ctx(source,{method:'POST',body:review(revision)}));
 assert.equal(r.status,409);assert.equal((await r.json()).code,'STALE_WORKSHOP_REVIEW');
 assert.equal(source.audit.length,0);
});
test('657 Creators page and API have guarded route ownership, accessible manual source inspection and bounded code',()=>{
 assert.equal(moduleKeyForPath('/admin/workshop-production/'),MODULE_KEYS.CREATORS);
 assert.equal(moduleKeyForPath('/api/admin/workshop-production-657'),MODULE_KEYS.CREATORS);
 const page=readFileSync(resolve(root,'admin/workshop-production/index.html'),'utf8');
 const client=readFileSync(resolve(root,'public/js/admin-workshop-production-657.js'),'utf8');
 const api=readFileSync(resolve(root,'functions/api/admin/workshop-production-657.js'),'utf8');
 assert.match(page,/<h1>Workshop production/);assert.match(page,/role="status" aria-live="polite"/);
 assert.match(page,/id="dd657Confirm" type="checkbox" required/);
 assert.match(page,/private-learning QA not applicable/i);
 assert.match(client,/addEventListener\('submit'/);
 assert.doesNotMatch(client,/setTimeout\(|setInterval\(/);
 assert.doesNotMatch(api,/UPDATE creative_work_projects|UPDATE creative_work_events|UPDATE products|UPDATE site_item_inventory/);
 assert.match(api,/WHERE setting_key=\?/);assert.match(api,/is_public=0 AND setting_value=\?/);
});


import {DatabaseSync} from 'node:sqlite';
test('774 actual source plan SQL: project isolation, active bookings, approved recipe matching, bounded read-only and denial',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 try{
 sqlite.exec(`CREATE TABLE creative_work_projects(creative_work_project_id INTEGER PRIMARY KEY,project_title,project_status,project_type);
 CREATE TABLE creative_work_order_events(creative_work_project_id INTEGER,creative_project_operation_id INTEGER,creative_work_order_event_id INTEGER,event_kind TEXT,to_status TEXT);
 CREATE TABLE creative_project_operation_dependencies(creative_project_operation_id INTEGER,predecessor_operation_id INTEGER,dependency_type TEXT);
 CREATE TABLE inventory_processes(inventory_process_id INTEGER PRIMARY KEY,process_name);
 CREATE TABLE creative_project_operations(creative_project_operation_id INTEGER PRIMARY KEY,creative_work_project_id,inventory_process_id,operation_order,operation_title,plan_status,planned_duration_minutes);
 CREATE TABLE creative_project_operation_resources(creative_project_operation_resource_id INTEGER PRIMARY KEY,creative_project_operation_id,resource_role,planned_quantity,planned_unit,site_item_inventory_id);
 CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER PRIMARY KEY,item_name,is_active);
 CREATE TABLE creative_resource_calendar_entries(creative_resource_calendar_entry_id INTEGER PRIMARY KEY,creative_work_project_id,entry_kind,title,starts_at_utc,ends_at_utc,entry_status,override_conflict,resource_site_item_inventory_id);
 CREATE TABLE workshop_knowledge_entries(workshop_knowledge_entry_id INTEGER PRIMARY KEY,title,review_status);
 CREATE TABLE workshop_knowledge_recipe_versions(workshop_knowledge_recipe_version_id INTEGER PRIMARY KEY,workshop_knowledge_entry_id,version_number,generalization_status,approved_at,source_creative_work_project_id,recipe_state);
 CREATE TABLE workshop_knowledge_recipe_processes(workshop_knowledge_recipe_version_id,inventory_process_id);
 INSERT INTO creative_work_projects VALUES(17,'Private casting','in_progress','maker_project'),(18,'Other project','active','maker_project'),(19,'Archived','archived','research');
 INSERT INTO inventory_processes VALUES(1,'Casting'),(2,'Laser');
 INSERT INTO creative_project_operations VALUES(11,17,1,1,'Prepare mould','planned',45),(12,17,1,2,'Pour','blocked',NULL),(13,17,2,3,'Retired','retired',1),(21,18,2,1,'Other project operation','ready',5);
 INSERT INTO creative_work_order_events VALUES(17,11,1,'transition','ready'),(18,11,2,'transition','completed');
 INSERT INTO creative_project_operation_dependencies VALUES(12,11,'finish_to_start'),(12,21,'finish_to_start'),(21,11,'finish_to_start');
 INSERT INTO site_item_inventory VALUES(101,'Silver',1),(102,'Old fixture',0);
 INSERT INTO creative_project_operation_resources VALUES(1,11,'material',5,'g',101),(2,12,'fixture',NULL,NULL,102),(3,21,'tool',1,'unit',102),(4,13,'tool',1,'unit',102);
 INSERT INTO workshop_knowledge_entries VALUES(1,'Casting evidence','approved'),(2,'Related casting','approved'),(3,'Superseded','approved'),(4,'Hidden','draft'),(5,'Unrelated','approved');
 INSERT INTO workshop_knowledge_recipe_versions VALUES(1,1,2,'worked_once','2026-01-01',17,'approved'),(2,2,1,'measured','2026-01-01',18,'approved'),(3,3,1,'worked_once','2026-01-01',17,'superseded'),(4,4,1,'worked_once','2026-01-01',17,'approved'),(5,5,1,'worked_once','2026-01-01',18,'approved');
 INSERT INTO workshop_knowledge_recipe_processes VALUES(2,1),(3,1),(4,1),(5,2);
 ALTER TABLE site_item_inventory ADD COLUMN source_type TEXT;
 ALTER TABLE site_item_inventory ADD COLUMN stock_unit_label TEXT;
 ALTER TABLE site_item_inventory ADD COLUMN on_hand_quantity REAL;
 ALTER TABLE site_item_inventory ADD COLUMN reserved_quantity REAL;
 ALTER TABLE site_item_inventory ADD COLUMN incoming_quantity REAL;
 ALTER TABLE site_item_inventory ADD COLUMN reorder_level REAL;
 ALTER TABLE site_item_inventory ADD COLUMN do_not_reorder INTEGER;
 ALTER TABLE site_item_inventory ADD COLUMN supplier_name TEXT;
 ALTER TABLE site_item_inventory ADD COLUMN unit_cost_cents INTEGER;
 UPDATE site_item_inventory SET source_type='supply',stock_unit_label='g',on_hand_quantity=10,reserved_quantity=7,incoming_quantity=20,reorder_level=2,do_not_reorder=0,supplier_name='Supplier A',unit_cost_cents=500 WHERE site_item_inventory_id=101;
 CREATE TABLE maker_project_bom_lines(site_item_inventory_id INTEGER,creative_work_project_id INTEGER,line_status TEXT,usage_units_per_stock_unit_snapshot REAL,planned_usage_quantity REAL,stock_unit_label_snapshot TEXT);
 INSERT INTO maker_project_bom_lines VALUES(101,17,'planned',2,12,'g'),(101,17,'planned',1,4,'g'),(101,18,'planned',1,90,'g'),(101,17,'retired',1,90,'g'),(102,17,'planned',1,4,'piece'),(999,17,'planned',1,1,'g');
 CREATE TABLE creative_project_material_reservations(site_item_inventory_id INTEGER,creative_work_project_id INTEGER,original_stock_quantity REAL,released_stock_quantity REAL);
 INSERT INTO creative_project_material_reservations VALUES(101,17,3,1),(101,18,5,0);
 CREATE TABLE supplier_purchase_orders(supplier_name TEXT,status TEXT,ordered_applied_at TEXT,received_completed_at TEXT);
 INSERT INTO supplier_purchase_orders VALUES('Supplier A','received',datetime('now','-8 days'),datetime('now','-3 days')),('Supplier A','draft',datetime('now','-90 days'),datetime('now'));
 ALTER TABLE site_item_inventory ADD COLUMN do_not_reuse INTEGER;
 INSERT INTO site_item_inventory(site_item_inventory_id,item_name,is_active,source_type,do_not_reuse) VALUES(103,'Lathe',1,'tool',0),(104,'Laser',1,'tool',0),(105,'Foreign tool',1,'tool',0),(106,'Unreviewed tool',1,'tool',0);
 INSERT INTO creative_project_operation_resources VALUES(5,11,'tool',1,'unit',103),(6,12,'tool',1,'unit',104),(7,21,'tool',1,'unit',105),(8,12,'tool',1,'unit',106),(9,13,'tool',1,'unit',105);
 CREATE TABLE inventory_tool_lifecycle_profiles(site_item_inventory_id INTEGER PRIMARY KEY,lifecycle_status TEXT,condition_status TEXT,last_service_at TEXT,next_service_at TEXT,service_interval_days INTEGER);
 CREATE TABLE site_tool_lifecycle_profiles(site_item_inventory_id INTEGER PRIMARY KEY,condition_status TEXT,last_inspected_at TEXT,next_service_due_at TEXT);
 CREATE TABLE inventory_tool_lifecycle_events(site_item_inventory_id INTEGER,event_type TEXT,occurred_at TEXT);
 CREATE TABLE maker_tool_safety_checks(maker_tool_safety_check_id INTEGER PRIMARY KEY,site_item_inventory_id INTEGER,check_kind TEXT,result TEXT,created_at TEXT);
 CREATE TABLE site_inventory_usage_movements(site_item_inventory_id INTEGER,created_at TEXT);
 INSERT INTO inventory_tool_lifecycle_profiles VALUES(103,'active','good',date('now','-30 days'),date('now','+30 days'),60),(104,'active','good',date('now','-60 days'),date('now','+60 days'),120);
 INSERT INTO site_tool_lifecycle_profiles VALUES(103,'good',date('now','-1 day'),date('now','-1 day')),(104,'good',date('now','-1 day'),date('now','+10 days'));
 INSERT INTO inventory_tool_lifecycle_events VALUES(103,'calibration',date('now','-2 days')),(103,'calibration',date('now','+10 days'));
 INSERT INTO maker_tool_safety_checks VALUES(1,103,'calibration','passed',date('now','-3 days')),(2,103,'calibration','failed',date('now','-1 day')),(3,103,'condition_inspection','passed',date('now')),(4,104,'calibration','passed',date('now','-1 day'));
 INSERT INTO site_inventory_usage_movements VALUES(103,date('now','-1 day')),(103,date('now','-2 days')),(105,date('now'));
 `);
 const start=new Date(Date.now()+3600000).toISOString().slice(0,19)+'Z',end=new Date(Date.now()+7200000).toISOString().slice(0,19)+'Z';
 const booking=sqlite.prepare('INSERT INTO creative_resource_calendar_entries VALUES(?,?,?,?,?,?,?,?,?)');
 booking.run(1,17,'project_booking','Active booking',start,end,'active',0,101);
 booking.run(2,17,'project_deadline','Cancelled',start,end,'cancelled',0,null);
 booking.run(3,18,'project_booking','Other project',start,end,'active',0,101);
 booking.run(4,17,'project_deadline','Past','2020-01-01T00:00:00Z','2020-01-02T00:00:00Z','active',0,null);
 booking.run(5,17,'project_booking','Lathe booking',start,end,'active',0,103);
 booking.run(6,null,'maintenance','Lathe maintenance',start,end,'active',0,103);
 booking.run(7,null,'resource_hold','Cancelled laser hold',start,end,'cancelled',0,104);
 let reads=0;const adapter={prepare(sql){assert.match(sql.trim(),/^(?:SELECT\b|WITH demand AS \()/);assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i);assert.equal(sql.includes(';'),false);reads++;return{bind(...args){return{first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)})};}};}};
 const get=(query,options={})=>onRequestGet(ctx(adapter,{query,...options}));
 assert.equal((await get('?view=planning&project_id=17',{role:'customer'})).status,401);assert.equal(reads,0);
 assert.equal((await get('?view=planning&project_id=0')).status,400);
 assert.equal((await get('?view=planning&project_id=19')).status,404);
 const response=await get('?view=planning&project_id=17');assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private,no-store');
 const plan=await response.json();
 assert.equal(plan.planning_build,774);assert.equal(plan.forecast_build,782);assert.equal(plan.scheduling_build,787);assert.equal(plan.schedule_review.pending[0].work_status,'ready');assert.equal(plan.schedule_review.pending[1].unmet_predecessors,1);assert.ok(plan.schedule_review.issues.includes('Missing, retired or foreign predecessor'));assert.equal(plan.schedule_review.optimistic_finish,null);assert.equal(plan.schedule_review.deadline_state,'OVERDUE / DUE NOW');
 const silver=plan.material_forecast.find(x=>x.site_item_inventory_id===101);assert.equal(silver.gross_stock_demand,10);assert.equal(silver.own_reserved,2);assert.equal(silver.available_for_project,5);assert.equal(silver.gross_shortfall,5);assert.equal(silver.indicative_shortfall_cost_cents,2500);assert.equal(silver.sample_count,1);assert.ok(Math.abs(silver.observed_days-5)<0.001);
 assert.equal(plan.material_forecast.find(x=>x.site_item_inventory_id===102).gross_shortfall,null);assert.equal(plan.material_forecast.find(x=>x.site_item_inventory_id===999).gross_shortfall,null);assert.deepEqual(plan.operations.map(o=>o.creative_project_operation_id),[11,12]);
 assert.deepEqual(plan.resources.map(o=>o.item_name),['Silver','Lathe','Old fixture','Laser','Unreviewed tool']);assert.deepEqual(plan.calendar.map(o=>o.title),['Active booking','Lathe booking']);
 assert.equal(plan.equipment_build,784);assert.deepEqual(plan.equipment.map(e=>e.site_item_inventory_id),[103,104,106]);
 const lathe=plan.equipment[0];assert.equal(lathe.review_state,'HOLD');assert.equal(lathe.calibration_result,'failed');assert.equal(lathe.conflicting_bookings,1);assert.equal(lathe.upcoming_blocks,1);assert.equal(lathe.usage_event_count,2);assert.ok(lathe.review_reasons.includes('Service due or overdue'));assert.ok(lathe.last_calibration_event<lathe.calibration_checked_at);assert.equal(lathe.physical_readiness_verified,false);
 assert.equal(plan.equipment[1].review_state,'DUE SOON / SCHEDULE REVIEW');assert.equal(plan.equipment[1].upcoming_blocks,0);assert.equal(plan.equipment[2].review_state,'REVIEW REQUIRED');
 assert.deepEqual(plan.recipes.map(o=>o.relationship).sort(),['related_process','source_project']);
 assert.equal(plan.physical_availability_verified,false);assert.equal(plan.automatic_recipe_application,false);
 for(let i=30;i<75;i++)sqlite.prepare('INSERT INTO creative_project_operations VALUES(?,?,?,?,?,?,?)').run(i,17,1,i,'More','planned',1);
 for(let i=1100;i<1141;i++)sqlite.prepare('INSERT INTO maker_project_bom_lines VALUES(?,?,?,?,?,?)').run(i,17,'planned',1,1,'g');
 const bounded=await (await get('?view=planning&project_id=17')).json();assert.equal(bounded.material_forecast.length,40);assert.equal(bounded.forecast_truncated,true);assert.equal(bounded.operations.length,40);assert.equal(bounded.truncated,true);assert.ok(bounded.schedule_review.issues.includes('Operation or dependency scope truncated'));
 sqlite.exec('DROP TABLE workshop_knowledge_recipe_versions');
 assert.equal((await get('?view=planning&project_id=17')).status,503);
 }finally{sqlite.close();}
});


test('776 actual source evidence SQL excludes cross-project and void run links, preserves reversals, denies unauthorized reads and fails closed',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 try{
 sqlite.exec(`CREATE TABLE creative_work_projects(creative_work_project_id INTEGER PRIMARY KEY,project_title,project_status);
 CREATE TABLE creative_project_production_runs(creative_project_production_run_id INTEGER PRIMARY KEY,creative_work_project_id,run_identifier,run_status,planned_quantity,actual_quantity,accepted_quantity,rework_quantity,scrap_quantity,quantity_unit,reviewed_at);
 CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER PRIMARY KEY,stock_unit_label,item_name);
 CREATE TABLE creative_project_inventory_posts(creative_project_inventory_post_id INTEGER PRIMARY KEY,creative_work_project_id,site_item_inventory_id,posting_status,stock_quantity_consumed,created_at);
 CREATE TABLE creative_project_production_run_material_evidence(creative_project_production_run_id,creative_project_inventory_post_id);
 CREATE TABLE creative_project_production_run_qa_checks(creative_project_production_run_qa_check_id INTEGER PRIMARY KEY,creative_project_production_run_id,checkpoint_label,qa_status,checked_at);
 CREATE TABLE creative_project_production_run_handoffs(creative_project_production_run_handoff_id INTEGER PRIMARY KEY,creative_project_production_run_id,handoff_kind,recorded_at);
 INSERT INTO creative_work_projects VALUES(17,'Silver casting','in_progress'),(18,'Other project','active'),(19,'Archived','archived');
 INSERT INTO creative_project_production_runs VALUES(1,17,'Run A','reviewed',4,4,2,1,1,'piece','2026-12-02'),(2,17,'Voided','void',2,2,2,0,0,'piece','2026-12-02'),(3,18,'Other run','reviewed',3,3,3,0,0,'piece','2026-12-02');
 INSERT INTO site_item_inventory VALUES(1,'g','Silver');
 INSERT INTO creative_project_inventory_posts VALUES(1,17,1,'posted',5,'2026-12-02'),(2,17,1,'reversed',2,'2026-12-02'),(3,18,1,'posted',99,'2026-12-02');
 INSERT INTO creative_project_production_run_material_evidence VALUES(1,1),(2,1),(3,1),(3,3);
 INSERT INTO creative_project_production_run_qa_checks VALUES(1,1,'Inspect cast','rework','2026-12-02'),(2,2,'Void check','pass','2026-12-02'),(3,3,'Foreign check','pass','2026-12-02');
 INSERT INTO creative_project_production_run_handoffs VALUES(1,1,'pending','2026-12-02'),(2,2,'inventory','2026-12-02'),(3,3,'order','2026-12-02');
 ALTER TABLE creative_project_production_runs ADD COLUMN custom_request_id INTEGER;
 ALTER TABLE creative_project_production_run_handoffs ADD COLUMN order_id INTEGER;
 CREATE TABLE orders(order_id INTEGER PRIMARY KEY,order_status TEXT,payment_status TEXT,fulfillment_type TEXT,shipping_country TEXT,currency TEXT);
 CREATE TABLE custom_request_order_status_links(order_id INTEGER,custom_request_id INTEGER,link_status TEXT,voided_at TEXT,expired_at TEXT);
 CREATE TABLE creative_project_manufacturing_lifecycles(custom_request_id INTEGER,creative_work_project_id INTEGER);
 CREATE TABLE maker_order_fulfillment_evidence(evidence_id INTEGER PRIMARY KEY,order_id INTEGER,event_kind TEXT);
 UPDATE creative_project_production_runs SET custom_request_id=71 WHERE creative_project_production_run_id=1;
 INSERT INTO orders VALUES(100,'processing','paid','shipping','CA','CAD'),(101,'processing','paid','shipping','CA','CAD');
 INSERT INTO custom_request_order_status_links VALUES(100,71,'active',NULL,NULL),(101,72,'active',NULL,NULL);
 INSERT INTO creative_project_manufacturing_lifecycles VALUES(71,17),(72,18);
 INSERT INTO maker_order_fulfillment_evidence VALUES(1,100,'packing_review'),(2,100,'damage_hold');
 INSERT INTO creative_project_production_run_handoffs VALUES(4,1,'order','2026-12-02',100),(5,1,'order','2026-12-02',101);
 INSERT INTO creative_project_production_run_qa_checks VALUES(4,1,'Passed inspection','pass','2026-12-02'),(5,1,'Not required','not_applicable','2026-12-02');
 CREATE TABLE creative_project_inventory_reversals(creative_project_inventory_post_id INTEGER);
 CREATE TABLE maker_project_bom_actual_links(creative_project_inventory_post_id INTEGER UNIQUE,maker_project_bom_line_id INTEGER);
 CREATE TABLE maker_project_bom_lines(maker_project_bom_line_id INTEGER PRIMARY KEY,creative_work_project_id INTEGER,site_item_inventory_id INTEGER,inventory_purchase_lot_id INTEGER);
 CREATE TABLE inventory_purchase_lots(inventory_purchase_lot_id INTEGER PRIMARY KEY,site_item_inventory_id INTEGER,lot_code TEXT,supplier_name TEXT,lot_status TEXT);
 CREATE TABLE maker_quality_attempts(maker_quality_attempt_id INTEGER PRIMARY KEY,creative_work_project_id INTEGER,creative_project_production_run_id INTEGER,outcome TEXT,safety_state TEXT);
 CREATE TABLE maker_quality_release_reviews(maker_quality_release_review_id INTEGER PRIMARY KEY,maker_quality_attempt_id INTEGER,decision TEXT);
 CREATE TABLE maker_finished_pieces(maker_finished_piece_id INTEGER PRIMARY KEY,serial_code TEXT,product_id INTEGER,maker_quality_attempt_id INTEGER,product_finished_inventory_lot_id INTEGER);
 CREATE TABLE product_finished_inventory_lots(product_finished_inventory_lot_id INTEGER PRIMARY KEY,product_id INTEGER,lot_key TEXT,lot_status TEXT,product_production_run_id INTEGER);
 CREATE TABLE product_production_runs(product_production_run_id INTEGER PRIMARY KEY,product_id INTEGER,run_status TEXT);
 CREATE TABLE product_production_run_material_lots(product_production_run_material_lot_id INTEGER PRIMARY KEY,product_production_run_id INTEGER,inventory_purchase_lot_id INTEGER,site_item_inventory_id INTEGER,lot_code_snapshot TEXT,supplier_name_snapshot TEXT,quantity_consumed REAL,stock_unit_label TEXT);
 CREATE TABLE maker_finished_piece_claims(maker_finished_piece_claim_id INTEGER PRIMARY KEY,maker_finished_piece_id INTEGER,action TEXT,order_item_id INTEGER);
 CREATE TABLE order_items(order_item_id INTEGER PRIMARY KEY,order_id INTEGER,product_id INTEGER);
 INSERT INTO creative_project_inventory_reversals VALUES(2);
 INSERT INTO inventory_purchase_lots VALUES(5,1,'SILVER-5','Original supplier','consumed'),(6,1,'PLAN-6','Planned supplier','available');
 INSERT INTO maker_project_bom_lines VALUES(1,17,1,6),(2,18,1,5);
 INSERT INTO maker_project_bom_actual_links VALUES(1,1),(2,2);
 INSERT INTO maker_quality_attempts VALUES(1,17,1,'first_quality','safe'),(2,18,3,'first_quality','safe');
 ALTER TABLE maker_quality_attempts ADD COLUMN failure_cause TEXT;
 ALTER TABLE maker_quality_attempts ADD COLUMN repair_notes TEXT;
 ALTER TABLE maker_quality_attempts ADD COLUMN lessons_learned TEXT;
 ALTER TABLE maker_quality_attempts ADD COLUMN created_at TEXT;
 ALTER TABLE maker_quality_attempts ADD COLUMN parent_attempt_id INTEGER;
 UPDATE maker_quality_attempts SET failure_cause='Recorded casting porosity',lessons_learned='Review casting conditions' WHERE maker_quality_attempt_id=1;
 INSERT INTO maker_quality_attempts(maker_quality_attempt_id,creative_work_project_id,creative_project_production_run_id,outcome,safety_state,parent_attempt_id,repair_notes,lessons_learned,created_at)
 VALUES(3,17,1,'second_quality','safe',1,'Reviewed repair','Inspect again','2026-12-02'),(4,17,2,'reject','unsafe',2,'Foreign parent reference','Void history retained','2026-12-03');
 INSERT INTO maker_quality_release_reviews VALUES(1,1,'approved_for_sale'),(2,1,'hold');
 INSERT INTO product_production_runs VALUES(11,7,'posted'),(12,8,'posted'),(13,9,'reversed');
 INSERT INTO product_finished_inventory_lots VALUES(21,7,'FIN-21','available',11),(22,8,'FOREIGN','available',12);
 INSERT INTO maker_finished_pieces VALUES(31,'SERIAL-31',7,1,21),(32,'SERIAL-32',7,1,21),(33,'FOREIGN-SERIAL',8,2,22),(34,'MISMATCH',7,1,22);
 INSERT INTO product_production_run_material_lots VALUES(41,11,5,1,'SILVER-5','Original supplier',2,'g'),(42,12,5,1,'SILVER-5','Original supplier',1,'g'),(43,13,5,1,'SILVER-5','Original supplier',1,'g'),(44,11,6,999,'BAD MATCH','Unknown',1,'g');
 INSERT INTO order_items VALUES(51,100,7),(52,101,8);
 INSERT INTO maker_finished_piece_claims VALUES(61,31,'sold',51),(62,32,'sold',52);
 ALTER TABLE creative_project_manufacturing_lifecycles ADD COLUMN creative_project_manufacturing_lifecycle_id INTEGER;
 UPDATE creative_project_manufacturing_lifecycles SET creative_project_manufacturing_lifecycle_id=custom_request_id;
 ALTER TABLE custom_request_order_status_links ADD COLUMN custom_request_order_status_link_id INTEGER;
 UPDATE custom_request_order_status_links SET custom_request_order_status_link_id=order_id;
 CREATE TABLE maker_commission_completion_reviews(maker_commission_completion_review_id INTEGER PRIMARY KEY,custom_request_id INTEGER,decision TEXT,created_at TEXT,source_proof_version_id INTEGER,source_finished_piece_id INTEGER,source_traveler_run_id INTEGER,source_order_status_link_id INTEGER);
 CREATE TABLE custom_request_proof_versions(custom_request_proof_version_id INTEGER PRIMARY KEY,custom_request_id INTEGER,version_number INTEGER,proof_status TEXT,internal_production_approval_required INTEGER,internal_production_approval_status TEXT);
 CREATE TABLE maker_traveler_runs(maker_traveler_run_id INTEGER PRIMARY KEY,creative_work_project_id INTEGER);
 CREATE TABLE maker_traveler_run_steps(maker_traveler_run_step_id INTEGER PRIMARY KEY,maker_traveler_run_id INTEGER);
 CREATE TABLE maker_traveler_step_events(maker_traveler_step_event_id INTEGER PRIMARY KEY,maker_traveler_run_step_id INTEGER,event_kind TEXT);
 INSERT INTO maker_commission_completion_reviews VALUES(1,71,'maker_handoff_ready','2026-12-01',1,31,1,100),(2,72,'maker_handoff_ready','2026-12-01',3,33,2,101);
 INSERT INTO custom_request_proof_versions VALUES(1,71,1,'approved',0,NULL),(2,71,2,'draft',0,NULL),(3,72,1,'approved',0,NULL);
 INSERT INTO maker_traveler_runs VALUES(1,17),(2,18);
 INSERT INTO maker_traveler_run_steps VALUES(1,1),(2,1);
 INSERT INTO maker_traveler_step_events VALUES(1,1,'complete'),(2,2,'complete'),(3,2,'reopen');
 `);
 let reads=0;const adapter={prepare(sql){assert.match(sql.trim(),/^SELECT/);reads++;return{bind(...args){return{first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)})};}};}};
 const get=(query,options={})=>onRequestGet(ctx(adapter,{query,...options}));
 assert.equal((await get('?view=evidence&project_id=17',{role:'customer'})).status,401);assert.equal(reads,0);
 assert.equal((await get('?view=evidence&project_id=19')).status,404);
 const result=await get('?view=evidence&project_id=17');assert.equal(result.status,200);assert.equal(result.headers.get('Cache-Control'),'private,no-store');
 const data=await result.json();assert.equal(data.evidence_build,776);assert.equal(data.runs.length,2);assert.equal(data.runs[0].run_status,'void');
 assert.equal(data.postings.length,2);assert.equal(data.postings[0].posting_status,'reversed');assert.equal(data.postings[1].reviewed_run_links,1);
 assert.deepEqual(data.qa_checks.map(q=>q.qa_status),['not_applicable','pass','rework']);assert.deepEqual(data.handoffs.map(h=>h.handoff_kind),['order','order','pending']);
 assert.equal(data.readiness_build,781);assert.equal(data.release_authorized,false);assert.equal(data.runs[1].qa_pass_count,1);assert.equal(data.runs[1].qa_exception_count,1);
 assert.equal(data.handoffs[0].order_id,null);assert.equal(data.handoffs[1].order_id,100);assert.equal(data.handoffs[1].latest_fulfillment_evidence,'damage_hold');
 assert.equal(data.traceability_build,783);assert.equal(data.recall_authorized,false);
 assert.equal(data.delivery_build,788);assert.equal(data.commission_delivery.length,1);const delivery=data.commission_delivery[0];assert.equal(delivery.custom_request_id,71);assert.equal(delivery.current_proof_id,2);assert.equal(delivery.latest_quality_decision,'hold');assert.equal(delivery.completed_steps,1);assert.equal(delivery.historical_exceptions,1);assert.equal(delivery.delivery_verified,false);assert.match(delivery.review_state,/HOLD/);assert.ok(delivery.review_reasons.includes('Exception history requires explicit reconciliation'));
 sqlite.exec("UPDATE custom_request_order_status_links SET link_status='expired' WHERE order_id=100");const expired=await (await get('?view=evidence&project_id=17')).json();assert.equal(expired.commission_delivery[0].order_id,null);sqlite.exec("UPDATE custom_request_order_status_links SET link_status='active' WHERE order_id=100");
 assert.equal(data.quality_trends_build,785);assert.equal(data.quality_periods.length,1);assert.equal(data.quality_periods[0].actual,4);assert.equal(data.quality_periods[0].accepted,2);assert.equal(data.quality_periods[0].unclassified,0);
 const exception=data.defect_checkpoints.find(q=>q.rework===1);assert.ok(exception);assert.equal(exception.affected_runs,1);
 assert.equal(data.defect_checkpoints.length,3);assert.equal(data.improvement_attempts.length,3);assert.equal(data.improvement_attempts.find(x=>x.maker_quality_attempt_id===3).parent_attempt_id,1);
 assert.equal(data.improvement_attempts.find(x=>x.maker_quality_attempt_id===4).parent_attempt_id,null);assert.equal(data.improvement_attempts.find(x=>x.maker_quality_attempt_id===4).run_status,'void');
 assert.equal(data.improvement_attempts.find(x=>x.maker_quality_attempt_id===1).latest_decision,'hold');
 const material=data.material_references.find(x=>x.creative_project_inventory_post_id===1);assert.equal(material.lot_code,'PLAN-6');assert.equal(data.material_references.find(x=>x.creative_project_inventory_post_id===2).reversed,1);assert.equal(data.material_references.find(x=>x.creative_project_inventory_post_id===2).planned_lot_reference,null);
 assert.equal(data.finished_pieces.length,3);assert.equal(data.finished_pieces.find(x=>x.serial_code==='SERIAL-31').order_id,100);assert.equal(data.finished_pieces.find(x=>x.serial_code==='SERIAL-32').order_id,null);assert.equal(data.finished_pieces.find(x=>x.serial_code==='MISMATCH').lot_key,null);assert.equal(data.finished_pieces.find(x=>x.serial_code==='SERIAL-31').current_quality_decision,'hold');
 assert.equal(data.lot_allocations.length,2,'Two serials in one lot must not duplicate material allocations');assert.equal(data.lot_allocations.find(x=>x.matched_lot_id===5).posted_product_count,2);assert.equal(data.lot_allocations.find(x=>x.inventory_purchase_lot_id===6).matched_lot_id,null);
 assert.equal(data.physical_completion_verified,false);assert.equal(data.lot_genealogy_verified,false);assert.equal(data.customer_publication_authorized,false);
 sqlite.prepare("INSERT INTO creative_project_production_runs(creative_project_production_run_id,creative_work_project_id,run_identifier,run_status,planned_quantity,actual_quantity,accepted_quantity,rework_quantity,scrap_quantity,quantity_unit,reviewed_at) VALUES(4,17,'Different unit','reviewed',5,5,3,1,0,'g','2026-12-01')").run();
 const distinctUnits=await (await get('?view=evidence&project_id=17')).json();assert.equal(distinctUnits.quality_periods.length,2);assert.equal(distinctUnits.quality_periods.find(x=>x.unit==='g').unclassified,1);assert.equal(distinctUnits.quality_periods.find(x=>x.unit==='piece').actual,4);
 for(let i=4;i<90;i++)sqlite.prepare('INSERT INTO creative_project_inventory_posts VALUES(?,?,?,?,?,?)').run(i,17,1,'posted',1,'2026-12-02');
 const bounded=await (await get('?view=evidence&project_id=17')).json();assert.equal(bounded.postings.length,80);assert.equal(bounded.truncated,true);assert.equal(bounded.material_references.length,80);assert.equal(bounded.traceability_truncated,true);
 sqlite.exec('DROP TABLE creative_project_production_run_qa_checks');
 assert.equal((await get('?view=evidence&project_id=17')).status,503);
 }finally{sqlite.close();}
});

test('777 project review continuity prevents A-B-A stale results and duplicate pending evidence reads',()=>{
 const client=readFileSync(resolve(root,'public/js/admin-workshop-production-657.js'),'utf8');
 assert.match(client,/clearSource=\(\)=>\{sourceEpoch\+\+/);
 assert.match(client,/const epoch=sourceEpoch;/);
 assert.match(client,/if\(sourceEpoch!==epoch\|\|\$\('dd657Project'\)\.value!==id\)return;/);
 assert.match(client,/catch\(e\)\{if\(sourceEpoch===epoch\)\{clearSource/);
 assert.match(client,/planningButton\.disabled=evidenceButton\.disabled=planBusy\|\|!select\.value/);
 assert.match(client,/function resetPlan\(\)\{planEpoch\+\+;planBusy=false;/);
 assert.match(client,/\$\('dd657Project'\)\.disabled=search\.disabled=\$\('dd657LoadSource'\)\.disabled=planningButton\.disabled=evidenceButton\.disabled=true/);
});

import {runInNewContext} from 'node:vm';
test('778 actual workshop client isolates review drafts, confirmations and late source replies',async()=>{
 const client=readFileSync(resolve(root,'public/js/admin-workshop-production-657.js'),'utf8');
 const nodes=new Map(),requests=[],fields=[{disabled:false},{disabled:false}];
 function element(id=''){
  const e={id,value:'',checked:false,disabled:false,textContent:'',children:[],handlers:{},
    addEventListener(n,f){this.handlers[n]=f;},
    replaceChildren(){this.children=[];this.value='';},
    appendChild(c){this.children.push(c);return c;},
    dispatchEvent(ev){return this.handlers[ev.type]?.(ev);},
    querySelectorAll(){return fields;},
    reset(){for(const k of ['dd657Note','dd657Observed','dd657Stage','dd657Progress','dd657Purpose','dd657Qa'])get(k).value='';get('dd657Confirm').checked=get('dd657Personal').checked=false;}
  };return e;
 }
 function get(id){if(!nodes.has(id))nodes.set(id,element(id));return nodes.get(id);}
 const click=id=>get(id).handlers.click();
 function change(id){get('dd657Project').value=id;get('dd657Project').dispatchEvent({type:'change'});}
 function answer(data){const r=requests.shift();assert.ok(r);r.resolve({ok:true,json:async()=>({ok:true,...data})});}
 runInNewContext(client,{document:{getElementById:get,createElement:()=>element()},Event:class{constructor(type){this.type=type;}},
   fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,resolve})),crypto:{randomUUID:()=> 'fixture-id'}});
 const projects=[{creative_work_project_id:17,project_title:'A',project_key:'A',project_type:'maker',project_status:'active'},{creative_work_project_id:18,project_title:'B',project_key:'B',project_type:'maker',project_status:'active'}];
 const refresh=click('dd657LoadProjects');answer({projects});await refresh;
 change('17');const old=click('dd657LoadSource');change('18');change('17');answer({project:projects[0],version:1});await old;
 assert.equal(get('dd657Save').disabled,true);
 const load=click('dd657LoadSource');answer({project:projects[0],version:1,source_revision:'v1'});await load;
 assert.equal(get('dd657Save').disabled,false);
 get('dd657Note').value='Private observation from A';get('dd657Personal').checked=get('dd657Confirm').checked=true;
 change('18');assert.equal(get('dd657Note').value,'');assert.equal(get('dd657Confirm').checked,false);assert.equal(get('dd657Personal').checked,false);assert.equal(get('dd657Save').disabled,true);
 const next=click('dd657LoadSource');answer({project:projects[1],version:1,source_revision:'v2'});await next;
 const evidence=click('dd776Load');answer({project:projects[1],observed_at:'2026-12-03T14:00:00Z',truncated:true,runs:[{run_identifier:'reviewed run',creative_project_production_run_id:1,run_status:'reviewed',quantity_unit:'pieces',planned_quantity:10,actual_quantity:8,accepted_quantity:7,rework_quantity:null,scrap_quantity:1},{run_identifier:'void run',creative_project_production_run_id:2,run_status:'void',quantity_unit:'pieces',planned_quantity:2,actual_quantity:9}],postings:[],quality_trends_build:785,quality_trends_truncated:true,quality_periods:[{period:'2026-12',unit:'piece',run_count:1,actual:4,accepted:2,rework:1,scrap:1,unclassified:0}],defect_checkpoints:[{checkpoint_label:'Casting review',check_count:2,passed:1,rework:1,failed:0,not_applicable:0,affected_runs:1}],improvement_attempts:[{maker_quality_attempt_id:3,outcome:'second_quality',safety_state:'safe',parent_attempt_id:1,parent_outcome:'reject',lessons_learned:'Inspect again'}],traceability_build:783,traceability_truncated:true,material_references:[{creative_project_inventory_post_id:1,item_name:'Silver',posting_status:'posted',lot_code:'PLAN-6'}],finished_pieces:[{serial_code:'SERIAL-31',product_id:7,lot_key:'FIN-21',current_quality_decision:'hold',order_id:100}],lot_allocations:[{product_id:7,lot_key:'FIN-21',matched_lot_id:5,lot_code_snapshot:'SILVER-5',run_status:'posted',lot_status:'available',posted_product_count:2}],qa_checks:[{qa_status:'rework'},{qa_status:'pass'},{qa_status:'not_applicable'}],handoffs:[{handoff_kind:'order',order_id:100,order_status:'processing',payment_status:'paid',currency:'CAD',fulfillment_type:'shipping',shipping_country:'CA',latest_fulfillment_evidence:'damage_hold'},{handoff_kind:'order',order_id:null}]});await evidence;
 const collect=e=>[e.textContent,...e.children.flatMap(collect)];const rendered=collect(get('dd774Plan')).join(' ');
 assert.match(rendered,/actual minus plan -2/);assert.doesNotMatch(rendered,/actual minus plan 7/);assert.match(rendered,/rework unknown/);assert.match(rendered,/1 reviewed \/ 2 returned runs/);assert.match(rendered,/1 QA exceptions/);assert.match(rendered,/accepted share 50.0%/);assert.match(rendered,/1 distinct affected runs/);assert.match(rendered,/Repair of attempt #1/);assert.match(rendered,/Inspect again/);assert.match(rendered,/Partial quality results/);assert.match(rendered,/Planned lot PLAN-6/);assert.match(rendered,/actual purchase-lot identity not proven/);assert.match(rendered,/Purchase lot #5/);assert.match(rendered,/2 distinct products/);assert.match(rendered,/trace rows truncated/);assert.ok(get('dd774Plan').children.some(e=>e.href==='/admin/product-lineage/?product_id=7'));assert.match(rendered,/HOLD — inspect quantities and QA/);assert.match(rendered,/damage_hold/);assert.match(rendered,/no active source-linked order confirmed/);assert.ok(get('dd774Plan').children.some(e=>e.href==='/admin/order-fulfillment-care/?order_id=100'));assert.match(rendered,/Partial results/);
 const wrong=click('dd776Load');answer({project:projects[0]});await wrong;assert.match(get('dd774Status').textContent,/Evidence project mismatch/);assert.equal(get('dd774Plan').children.length,0);
 get('dd657Note').value='Original observation from B';get('dd657Observed').value='2026-12-03T09:00';get('dd657Personal').checked=get('dd657Confirm').checked=true;
 const save=get('dd657Form').handlers.submit({preventDefault(){}});
 assert.equal(get('dd657Project').disabled,true);assert.equal(get('dd774Search').disabled,true);assert.ok(fields.every(f=>f.disabled));
 assert.equal(JSON.parse(requests[0].opts.body).project_id,18);answer({});await save;
 assert.equal(get('dd657Project').disabled,false);assert.ok(fields.every(f=>!f.disabled));assert.equal(get('dd657Confirm').checked,false);
});

test('790 reconciles private review and exact audit row without changing original records',async()=>{
 const source=db();const initial=await current(source);
 assert.equal(initial.audit_reconciliation.state,'NO_RECORDS');
 const response=await onRequestPost(ctx(source,{method:'POST',body:review(initial.source_revision)}));
 assert.equal(response.status,200);
 const matched=await current(source);assert.equal(matched.audit_reconciliation.state,'MATCHED');
 const original=[...source.audit[0]],writes=source.writes;
 source.audit.push([...original]);assert.equal((await current(source)).audit_reconciliation.receipts[0].state,'DUPLICATE');
 source.audit.pop();source.audit[0][0]=999;assert.equal((await current(source)).audit_reconciliation.receipts[0].state,'MISMATCH');
 source.audit.length=0;assert.equal((await current(source)).audit_reconciliation.receipts[0].state,'MISSING');
 source.audit.push(original);source.project.updated_at='2026-12-08 12:00:00';assert.equal((await current(source)).audit_reconciliation.current_source,false);
 assert.equal(source.writes,writes);
});

test('791 offline workshop recovery rehearsal rejects drift, missing tables and same-file inputs',async()=>{
 const {execFileSync}=await import('node:child_process');
 const out=execFileSync('python',['scripts/build791_workshop_recovery.py','--self-test'],{cwd:root,encoding:'utf8'});
 assert.match(out,/isolated fixture recovery checks passed/);
});
test('789 private workshop dashboard labels bounded reporting rather than financial totals',()=>{
 const client=readFileSync(resolve(root,'public/js/admin-workshop-production-657.js'),'utf8');
 assert.match(client,/Workshop reporting — returned records only/);
 assert.match(client,/Partial reporting scope/);
 assert.match(client,/not financial totals/);
});

test('792 interrupted audit persistence: original receipt readback, replay safety and private reconciliation',async()=>{
 const source=db(),snapshot=await current(source),body=review(snapshot.source_revision);
 source.auditFailure=true;
 const response=await onRequestPost(ctx(source,{method:'POST',body})),saved=await response.json();
 assert.equal(response.status,200);assert.equal(saved.saved,true);assert.equal(saved.audit_recorded,false);
 assert.equal(source.writes,1);assert.equal(source.audit.length,0);assert.match(saved.warning,/audit insertion failed/);
 const recovered=await (await onRequestGet(ctx(source,{query:'?project_id=17&request_key='+body.request_key}))).json();
 assert.equal(recovered.found,true);assert.equal(recovered.receipt.receipt_id,saved.receipt.receipt_id);
 assert.equal((await onRequestGet(ctx(source,{role:'customer',query:'?project_id=17&request_key='+body.request_key}))).status,401);
 assert.equal((await current(source)).audit_reconciliation.state,'REVIEW_REQUIRED');
 assert.equal((await current(source)).audit_reconciliation.receipts[0].state,'MISSING');
 source.auditFailure=false;
 const replay=await (await onRequestPost(ctx(source,{method:'POST',body}))).json();
 assert.equal(replay.replayed,true);assert.equal(source.writes,1);assert.equal(source.audit.length,0);
 const next=await current(source);
 const second=await (await onRequestPost(ctx(source,{method:'POST',body:review(next.source_revision,{expected_version:1,stage:'rework',qa_decision:'rework_required',source_event_id:69,progress_percent:45})}))).json();
 assert.equal(second.saved,true);assert.equal(second.audit_recorded,true);
 const final=await current(source);
 assert.equal(final.version,2);assert.deepEqual(final.audit_reconciliation.receipts.map(x=>x.state),['MATCHED','MISSING']);
 assert.equal(final.audit_reconciliation.state,'REVIEW_REQUIRED');
 assert.equal(source.writes,2);assert.equal(source.audit.length,1);assert.equal(source.project.project_status,snapshot.project.project_status);
 assert.equal(source.project.product_id,null);assert.equal(final.independently_verified,false);
 source.audit[0][6]='{malformed';assert.equal((await current(source)).audit_reconciliation.state,'UNAVAILABLE');
 assert.equal(source.writes,2);
});

test('793 real SQLite repair custody: independent actor, exact journal, conditional insert and replay',async()=>{
 const original=db(),initial=await current(original);
 original.auditFailure=true;
 const saved=await (await onRequestPost(ctx(original,{method:'POST',body:review(initial.source_revision)}))).json();
 assert.equal(saved.audit_recorded,false);
 const sqlite=new DatabaseSync(':memory:');
 try{
 sqlite.exec("CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value TEXT,is_public INTEGER); CREATE TABLE admin_action_audit(actor_user_id INTEGER,action_type TEXT,target_type TEXT,target_key TEXT,request_method TEXT,request_path TEXT,details_json TEXT,created_at TEXT)");
 const key='site.admin.workshop_production.v657.17',packed=original.docs.get(key);
 sqlite.prepare('INSERT INTO app_settings VALUES(?,?,0)').run(key,packed);
 const adapter={prepare(sql){return {bind(...args){return {first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})};}};}};
 const request={action:'repair_audit_receipt',project_id:17,receipt_id:saved.receipt.receipt_id,expected_version:1,confirm:true};
 const post=(patch={},actor=8,opts={})=>onRequestPost(ctx(adapter,{actor,method:'POST',body:{...request,...patch},...opts}));
 assert.equal((await post({},7)).status,403);
 assert.equal((await post({},8,{role:'customer'})).status,401);
 assert.equal((await post({},8,{origin:false})).status,403);
 assert.equal((await post({confirm:false})).status,400);
 assert.equal((await post({expected_version:2})).status,409);
 assert.equal((await post({project_id:18})).status,409);
 const repaired=await (await post()).json();
 assert.equal(repaired.repair_state,'REPAIRED');assert.equal(repaired.repair_actor_user_id,8);
 const replay=await (await post()).json();assert.equal(replay.replayed,true);
 const audit=sqlite.prepare('SELECT * FROM admin_action_audit').all();assert.equal(audit.length,1);
 assert.equal(audit[0].actor_user_id,8);assert.equal(audit[0].action_type,'workshop_793_receipt_repair');
 const details=JSON.parse(audit[0].details_json);assert.equal(details.original_actor_user_id,7);assert.equal(details.owner_attested,false);assert.equal(details.independently_verified,false);
 assert.equal(sqlite.prepare('SELECT setting_value FROM app_settings').get().setting_value,packed);
 sqlite.exec("UPDATE admin_action_audit SET details_json='{broken'");
 assert.equal((await post()).status,409);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM admin_action_audit').get().n,1);
 }finally{sqlite.close();}
});

test('794 isolated timed backup export recovery and stale/tampered evidence fail closed',async()=>{
 const {execFileSync}=await import('node:child_process');
 assert.match(execFileSync('python',['scripts/build794_workshop_backup_freshness.py','--self-test'],{cwd:root,encoding:'utf8'}),/timed recovery and freshness fixture checks passed/);
});

test('795 isolated media backup restore, checksum and independent source drift regression',async()=>{
 const {execFileSync}=await import('node:child_process');
 assert.match(execFileSync('python',['scripts/build795_workshop_media_recovery.py','--self-test'],{cwd:root,encoding:'utf8'}),/isolated media restoration and drift checks passed/);
});

test('795 expiring binding denies unauthorized requests and unlisted keys, never writes',async()=>{
 const {createHash}=await import('node:crypto');
 const token='a'.repeat(64),digest=createHash('sha256').update(token).digest('hex');
 const template=readFileSync(resolve(root,'scripts/recovery/build795-dev-binding-template.js'),'utf8');
 const load=async expires=>import('data:text/javascript;base64,'+Buffer.from(template.replace('__TOKEN_HASH__',digest).replace('__EXPIRES__',String(expires))).toString('base64'));
 const module=await load(Date.now()+60000),expired=await load(Date.now()-1000);
 let reads=0;
 const env={PRODUCT_DEV:{list:async()=>({objects:[{key:'fixture',size:3,etag:'test'}],truncated:false}),get:async()=>{reads++;return {body:new Uint8Array([1,2,3]),size:3,etag:'test',httpEtag:'"test"'};}}};
 const req=(key,body)=>new Request('https://temporary.example/api/read',{method:'POST',headers:{'x-recovery-token':key,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await module.onRequestPost({request:req('b'.repeat(64),{bucket:'product',action:'list'}),env})).status,403);
 assert.equal((await expired.onRequestPost({request:req(token,{bucket:'product',action:'list'}),env})).status,410);
 assert.equal((await module.onRequestPost({request:req(token,{bucket:'production',action:'list'}),env})).status,400);
 assert.equal((await module.onRequestPost({request:req(token,{bucket:'product',action:'get',key:'unlisted',size:3}),env})).status,409);
 assert.equal(reads,0);
 const valid=await module.onRequestPost({request:req(token,{bucket:'product',action:'get',key:'fixture',size:3}),env});
 assert.equal(valid.status,200);assert.deepEqual([...new Uint8Array(await valid.arrayBuffer())],[1,2,3]);assert.equal(reads,1);
});

test('798 deposit candidates never invent or exceed amount and expiry uses earliest valid source',async()=>{
 const {depositPlan,expiryOf}=await import('../functions/api/custom-request-quote.js');
 const base={link:{quote_total_cents:1000,expires_at:'2027-02-01T00:00:00Z'},batch_terms:{expires_at:'2027-01-01T00:00:00Z'},payment_candidates:[]};
 const candidate={candidate_type:'deposit',currency:'CAD',candidate_status:'draft',amount_cents:500,source_payload_json:'{"quoted_total_cents":1000}'};
 assert.equal(depositPlan(base).deposit_cents,null);
 assert.equal(depositPlan({...base,payment_candidates:[candidate]}).remaining_planned_cents,500);
 for(const c of [{...candidate,amount_cents:1200},{...candidate,currency:'USD'},{...candidate,source_payload_json:'{"quoted_total_cents":900}'}])assert.equal(depositPlan({...base,payment_candidates:[c]}).deposit_cents,null);
 assert.equal(depositPlan({...base,payment_candidates:[candidate,candidate]}).deposit_cents,null);
 assert.equal(expiryOf(base),'2027-01-01T00:00:00.000Z');
 assert.equal(expiryOf({...base,batch_terms:{expires_at:'invalid'}}),null);
});

test('798 guarded quote response rejects changed tier, foreign draft and duplicate response using real SQLite',async()=>{
 const {DatabaseSync:Sqlite}=await import('node:sqlite');
 const {quoteSnapshotSql,quoteResponseSql}=await import('../functions/api/custom-request-quote.js');
 const db=new Sqlite(':memory:');
 try{
 db.exec(`CREATE TABLE custom_requests(custom_request_id INTEGER PRIMARY KEY,request_key,request_type,product_interest,deadline_date,status);
 CREATE TABLE custom_request_quote_share_links(custom_request_quote_share_link_id INTEGER PRIMARY KEY,custom_request_id,quote_draft_id,version_number,share_status,quote_total_cents,scope_summary,payment_summary_json,expires_at,voided_at,expired_at,updated_at,title,customer_name,accepted_at,declined_at,customer_response_note,lifecycle_note);
 CREATE TABLE custom_request_quote_drafts(custom_request_quote_draft_id INTEGER PRIMARY KEY,custom_request_id,quote_status,quote_total_cents,estimated_budget_cents,scope_notes,updated_at,material_cost_cents,labor_cost_cents,pickup_shipping_cents,tax_estimate_cents);
 CREATE TABLE custom_request_quote_line_items(custom_request_quote_line_item_id INTEGER PRIMARY KEY,custom_request_id,quote_draft_id,line_label,line_type,quantity,unit_amount_cents,line_amount_cents,is_taxable,line_status,sort_order);
 CREATE TABLE custom_request_payment_candidates(custom_request_payment_candidate_id INTEGER PRIMARY KEY,custom_request_id,quote_draft_id,candidate_type,amount_cents,currency,due_date,description,candidate_status,source_payload_json);
 CREATE TABLE custom_request_quote_revisions(custom_request_quote_revision_id INTEGER PRIMARY KEY,custom_request_id);
 CREATE TABLE custom_request_quote_batch_terms(custom_request_quote_batch_terms_id,expires_at,updated_at,requested_quantity,quote_quantity,unit_assumption_mode,setup_charge_cents,prototype_sample_charge_cents,packaging_choice,packaging_charge_cents,personalization_scope,personalization_notes,unit_assumption_note,lead_time_min_days,lead_time_max_days,lead_time_assumption,handoff_method,handoff_notes,corporate_event_context,production_cost_state,production_cost_note,quote_draft_id);
 CREATE TABLE custom_request_quote_quantity_tiers(custom_request_quote_quantity_tier_id INTEGER PRIMARY KEY,custom_request_quote_batch_terms_id,tier_label,min_quantity,max_quantity,unit_amount_cents,is_selected,assumption_note,sort_order);
 INSERT INTO custom_requests VALUES(1,'r','commission','fixture',NULL,'quoted');
 INSERT INTO custom_request_quote_drafts VALUES(10,1,'shared',1000,1000,'scope','now',400,500,0,100),(11,2,'shared',1000,1000,'scope','now',400,500,0,100);
 INSERT INTO custom_request_quote_share_links(custom_request_quote_share_link_id,custom_request_id,quote_draft_id,version_number,share_status,quote_total_cents) VALUES(1,1,10,1,'active',1000),(2,2,10,1,'active',1000);
 INSERT INTO custom_request_quote_batch_terms(custom_request_quote_batch_terms_id,quote_draft_id) VALUES(3,10);
 INSERT INTO custom_request_quote_quantity_tiers VALUES(1,3,'tier',1,10,1000,1,NULL,1);`);
 const snapshot=()=>db.prepare(quoteSnapshotSql).get(1).snapshot;
 assert.equal(db.prepare(quoteSnapshotSql).get(2),undefined);
 const before=snapshot();
 db.exec('UPDATE custom_request_quote_quantity_tiers SET unit_amount_cents=900');
 const respond=value=>db.prepare(quoteResponseSql).run('accepted','accepted','accepted','fixture','marker',1,1,value).changes;
 assert.equal(respond(before),0);const current=snapshot();assert.equal(respond(current),1);assert.equal(respond(current),0);
 assert.equal(db.prepare('SELECT share_status FROM custom_request_quote_share_links WHERE custom_request_quote_share_link_id=1').get().share_status,'accepted');
 }finally{db.close()}
});

test('800 receiving identity guard and exact receipt lookup reject stale unit, wrong actor and foreign identity',async()=>{
 const {receivingIdentityGuard,receivingReceiptLookupSql}=await import('../functions/api/_lib/inventoryReceiving.js');
 const {DatabaseSync}=await import('node:sqlite');
 const item={site_item_inventory_id:7,is_active:1,source_type:'supply',stock_unit_label:'bottle'};
 const raw={expected_stock_unit:'bottle',identifier:'123',bind_identifier:0,expected_actor_id:1};
 assert.equal(receivingIdentityGuard(item,raw,{resolved:{site_item_inventory_id:7}},1),null);
 assert.equal(receivingIdentityGuard(item,raw,{resolved:{site_item_inventory_id:7}},2),'RECEIVING_ACTOR_CHANGED');
 assert.equal(receivingIdentityGuard(item,{...raw,expected_stock_unit:'ml'},{resolved:{site_item_inventory_id:7}},1),'STOCK_UNIT_CHANGED');
 assert.equal(receivingIdentityGuard(item,raw,{resolved:{site_item_inventory_id:8}},1),'IDENTIFIER_ITEM_CHANGED');
 assert.equal(receivingIdentityGuard(item,raw,{ambiguous:true},1),'IDENTIFIER_REVIEW_REQUIRED');
 assert.equal(receivingIdentityGuard(item,raw,{truncated:true},1),'IDENTIFIER_REVIEW_REQUIRED');
 assert.equal(receivingIdentityGuard(item,raw,{resolved:null},1),'UNKNOWN_IDENTIFIER_REQUIRES_EXPLICIT_BIND');
 assert.equal(receivingIdentityGuard(item,{...raw,bind_identifier:1},{resolved:null},1),null);
 assert.equal(receivingIdentityGuard({...item,source_type:'product'},raw,null,1),'ITEM_NOT_RECEIVABLE');
 const db=new DatabaseSync(':memory:');
 try{db.exec("CREATE TABLE inventory_receiving_claims(inventory_receiving_claim_id INTEGER PRIMARY KEY,site_item_inventory_id,quantity_received,claim_status,inventory_purchase_lot_id,receive_key,received_by_user_id);INSERT INTO inventory_receiving_claims VALUES(10,7,2,'completed',3,'fixture',1)");
 assert.equal(db.prepare(receivingReceiptLookupSql).get('fixture',1).inventory_receiving_claim_id,10);
 assert.equal(db.prepare(receivingReceiptLookupSql).get('fixture',2),undefined);
 assert.equal(db.prepare(receivingReceiptLookupSql).get('absent',1),undefined);
 }finally{db.close();}
});

test('800 mixed-letter stock identifiers never collapse into unrelated numeric codes',async()=>{
 const {normalizeIdentifierValue,resolveInventoryByIdentifier}=await import('../functions/api/_lib/inventoryReceiving.js');
 assert.equal(normalizeIdentifierValue('AB-123','barcode'),'AB-123');
 assert.notEqual(normalizeIdentifierValue('AB-123','barcode'),normalizeIdentifierValue('CD-123','barcode'));
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER PRIMARY KEY,source_type,external_key,item_name,category,on_hand_quantity,reserved_quantity,incoming_quantity,reorder_level,unit_cost_cents,stock_unit_label,usage_unit_label,supplier_name,supplier_sku,supplier_contact,source_url,amazon_url,is_active,updated_at);
 CREATE TABLE inventory_item_identifiers(inventory_item_identifier_id INTEGER PRIMARY KEY,site_item_inventory_id,identifier_type,identifier_value,normalized_value,verification_status,is_primary);
 INSERT INTO site_item_inventory(site_item_inventory_id,source_type,item_name,is_active) VALUES(1,'supply','Legacy mixed',1),(2,'supply','Numeric',1),(3,'supply','Other mixed',1);
 INSERT INTO inventory_item_identifiers VALUES(1,1,'barcode','AB-123','123','verified',1),(2,2,'barcode','123','123','verified',1),(3,3,'barcode','CD-123','123','verified',1);`);
 const adapter={prepare(sql){return {bind:(...args)=>({all:async()=>({success:true,results:db.prepare(sql).all(...args)})})}}};
 assert.equal((await resolveInventoryByIdentifier(adapter,'AB-123')).resolved.site_item_inventory_id,1);
 assert.equal((await resolveInventoryByIdentifier(adapter,'123')).resolved.site_item_inventory_id,2);
 assert.equal((await resolveInventoryByIdentifier(adapter,'CD-123')).resolved.site_item_inventory_id,3);
 assert.equal((await resolveInventoryByIdentifier(adapter,'EF-123')).resolved,null);
 await assert.rejects(()=>resolveInventoryByIdentifier({prepare:()=>({bind:()=>({all:async()=>({success:false})})})},'AB-123'),/source unavailable/);
 }finally{db.close()}
});

test('801 yield separates units and incomplete classifications, never turns historical returns into stock',async()=>{
 const {summarizeRecovery}=await import('../functions/api/admin/finished-quality.js');
 const runs=[
 {quantity_unit:'piece',actual_quantity:5,accepted_quantity:2,rework_quantity:1,scrap_quantity:1},
 {quantity_unit:'piece',actual_quantity:5,accepted_quantity:3,rework_quantity:0,scrap_quantity:2},
 {quantity_unit:'g',actual_quantity:500,accepted_quantity:250,rework_quantity:100,scrap_quantity:100},
 {quantity_unit:'',actual_quantity:3,accepted_quantity:2,rework_quantity:0,scrap_quantity:0},
 {quantity_unit:'piece',actual_quantity:2,accepted_quantity:3,rework_quantity:0,scrap_quantity:0},
 {quantity_unit:'g',actual_quantity:null,accepted_quantity:1,rework_quantity:0,scrap_quantity:0}];
 const receipt={creative_project_inventory_reversal_id:801,stock_quantity_restored:0.25,matched_fields:1,usage_count:1,original_stock_unit:'bottle',current_stock_unit:'bottle'};
 const result=summarizeRecovery(runs,[receipt,{...receipt,creative_project_inventory_reversal_id:802,current_stock_unit:'ml'},{...receipt,creative_project_inventory_reversal_id:803,matched_fields:0}],[{outcome:'salvage'}]);
 assert.equal(result.invalid_runs,3);
 assert.deepEqual(result.yield_by_unit.find(x=>x.unit==='piece'),{unit:'piece',runs:2,actual:10,accepted:5,rework:1,scrap:3,unclassified:1,accepted_share:50});
 assert.equal(result.yield_by_unit.find(x=>x.unit==='g').actual,500);
 assert.equal(result.historical_returns[0].state,'HISTORICAL_RETURN_FIELDS_MATCHED');
 assert.equal(result.historical_returns[1].quantity_label,'bottle');
 assert.ok(result.historical_returns[1].reasons.includes('STOCK_UNIT_CHANGED'));
 assert.ok(result.historical_returns[2].reasons.includes('RETURN_SOURCE_MISMATCH'));
 assert.equal(result.stock_added,false);assert.equal(result.material_reuse_verified,false);assert.equal(result.physical_mass_balance_verified,false);
 assert.equal(summarizeRecovery(Array(101).fill(runs[0]),[],[]).truncated,true);
});
