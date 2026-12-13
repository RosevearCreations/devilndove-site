import assert from 'node:assert/strict';
import test from 'node:test';
import {buildCapacityReport,workloadSql,workloadReview,dependencyForecast,portfolioRunsSql,portfolioSummary,managementReviewSql,managementReview} from '../functions/api/admin/_lib/crossProjectCapacity.js';
test('shared demand across two distinct projects is not time conflict or actual availability',()=>{
 const report=buildCapacityReport({
  projects:[{creative_work_project_id:5,project_title:'Project A'},{creative_work_project_id:9,project_title:'Project B'}],
  stations:[{site_item_inventory_id:101,item_name:'Forge A'},{site_item_inventory_id:102,item_name:'Forge B'}],
  storyLinks:[{creative_work_project_id:5,site_item_inventory_id:101}],
  requirements:[{creative_work_project_id:9,creative_project_operation_resource_id:201,site_item_inventory_id:51,item_name:'Shared tongs',station_id:101},
    {creative_work_project_id:9,creative_project_operation_resource_id:201,site_item_inventory_id:51,item_name:'Shared tongs',station_id:102}]
 });
 assert.equal(report.summary.shared_demand_stations,1);
 assert.deepEqual(report.workstations[0].demand_project_ids,[5,9]);
 assert.deepEqual(report.projects[1].workstation_ids,[101,102]);
 assert.equal(report.projects[1].operation_demands,1);
 assert.equal(report.workstations[0].capacity_state,'AVAILABILITY_UNVERIFIED');
 assert.equal(report.workstations[0].actual_available_slots,null);
 assert.equal(report.allocations_created,0);
});
test('unmapped tools and truncated source rows fail open as warning, never invented available',()=>{
 const report=buildCapacityReport({projects:[{creative_work_project_id:7,project_title:'C'}],
 requirements:[{creative_work_project_id:7,creative_project_operation_resource_id:3,site_item_inventory_id:88,item_name:'Not assigned',station_id:null}],
 truncated:{requirements:true}});
 assert.equal(report.projects[0].unmapped_equipment.length,1);
 assert.equal(report.completeness.operation_resource_rows_truncated,true);
 assert.equal(report.availability,'UNVERIFIED_NO_CANONICAL_RESERVATION_OR_TIME_WINDOW');
});
test('does not invent stations or include unrelated project source records',()=>{
 const report=buildCapacityReport({projects:[{creative_work_project_id:1,project_title:'One'}],
 stations:[{site_item_inventory_id:20,item_name:'Station'}],
 storyLinks:[{creative_work_project_id:2,site_item_inventory_id:20}]});
 assert.equal(report.workstations[0].demand_project_ids.length,0);
 assert.equal(report.projects[0].maker_story_station_links,0);
});

import {DatabaseSync} from 'node:sqlite';
test('786 workload isolates operations, counts time once, excludes retired/archived and cancelled deadlines',()=>{
 const d=new DatabaseSync(':memory:');
 try{
 d.exec(`CREATE TABLE creative_work_projects(creative_work_project_id INTEGER,project_status TEXT);
 CREATE TABLE creative_project_operations(creative_work_project_id INTEGER,creative_project_operation_id INTEGER,plan_status TEXT,planned_duration_minutes INTEGER);
 CREATE TABLE creative_work_order_events(creative_work_project_id INTEGER,creative_project_operation_id INTEGER,creative_work_order_event_id INTEGER,event_kind TEXT,to_status TEXT,minutes_worked INTEGER);
 CREATE TABLE creative_resource_calendar_entries(creative_work_project_id INTEGER,resource_site_item_inventory_id INTEGER,entry_kind TEXT,entry_status TEXT,starts_at_utc TEXT,ends_at_utc TEXT);
 INSERT INTO creative_work_projects VALUES(1,'active'),(2,'active'),(3,'archived');
 INSERT INTO creative_project_operations VALUES(1,11,'planned',60),(1,12,'blocked',NULL),(1,13,'planned',30),(1,14,'retired',900),(3,31,'planned',999);
 INSERT INTO creative_work_order_events VALUES(1,11,1,'time',NULL,10),(1,11,2,'time',NULL,20),(2,11,3,'time',NULL,99),(1,13,4,'transition','completed',NULL),(1,13,5,'time',NULL,25),(1,14,6,'time',NULL,900);
 INSERT INTO creative_resource_calendar_entries VALUES(1,NULL,'project_deadline','cancelled','2026-12-01T00:00:00Z','2026-12-02T00:00:00Z'),(1,NULL,'project_deadline','active','2026-12-10T00:00:00Z','2026-12-11T00:00:00Z'),(1,101,'project_booking','active','2026-12-10T10:00:00Z','2026-12-10T11:00:00Z'),(NULL,101,'maintenance','active','2026-12-10T10:30:00Z','2026-12-10T12:00:00Z'),(NULL,101,'resource_hold','active','2026-12-10T10:30:00Z','2026-12-10T12:00:00Z');`);
 const from='2026-12-07T00:00:00Z',to='2027-01-06T00:00:00Z',r=d.prepare(workloadSql).all(0,3,to,from,to,from,0,3);
 assert.equal(r.length,2);assert.equal(r[0].operation_count,3);assert.equal(r[0].open_operations,2);assert.equal(r[0].blocked_operations,1);assert.equal(r[0].known_open_planned_minutes,60);assert.equal(r[0].missing_open_estimates,1);assert.equal(r[0].recorded_minutes,55);assert.equal(r[0].open_recorded_minutes,30);assert.equal(r[0].maintenance_conflicts,1);assert.equal(r[0].recorded_deadline,'2026-12-11T00:00:00Z');
 assert.equal(workloadReview(r[0],Date.parse(from)).priority,'BLOCKER REVIEW');assert.equal(workloadReview(r[0],Date.parse(from)).open_estimates_complete,false);assert.equal(r[1].recorded_minutes,null);assert.equal(workloadReview(r[1],Date.parse(from)).priority,'DEADLINE UNKNOWN');
 }finally{d.close()}
});

test('787 dependency-only timing rejects cycles, foreign/retired, unfinished parents and partial execution',()=>{
 const now=Date.parse('2026-12-07T00:00:00Z'),deadline='2026-12-07T01:00:00Z';
 const op=(id,mins,state='ready')=>({creative_project_operation_id:id,operation_title:'Task '+id,plan_status:'planned',planned_duration_minutes:mins,work_status:state});
 const edge=(id,p)=>({creative_project_operation_id:id,matched_predecessor_id:p});
 const ops=[op(1,45),op(2,30),op(3,15)];
 let r=dependencyForecast(ops,[edge(2,1)],deadline,now);assert.equal(r.dependency_only_minutes,75);assert.equal(r.deadline_state,'PLAN EXCEEDS DEADLINE EVEN WITHOUT WAITING');assert.equal(r.delivery_verified,false);
 r=dependencyForecast(ops,[edge(2,1),edge(1,2)],deadline,now);assert.equal(r.optimistic_finish,null);assert.ok(r.issues.includes('Dependency cycle'));
 assert.equal(dependencyForecast(ops,[edge(2,null)],deadline,now).dependency_only_minutes,null);
 assert.equal(dependencyForecast([op(1,45,'in_progress')],[],deadline,now).optimistic_finish,null);
 assert.equal(dependencyForecast([op(1,45),op(2,30,'completed')],[edge(2,1)],deadline,now).optimistic_finish,null);
 assert.equal(dependencyForecast(ops,[],deadline,now,true).optimistic_finish,null);
 assert.equal(dependencyForecast([op(1,null)],[],deadline,now).optimistic_finish,null);
});

test('796 portfolio aggregates exact project page, reviewed runs, distinct units and unknown values',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE creative_work_projects(creative_work_project_id INTEGER PRIMARY KEY,project_status TEXT);
 CREATE TABLE creative_project_production_runs(creative_work_project_id INTEGER,run_status TEXT,quantity_unit TEXT,actual_quantity,accepted_quantity);
 INSERT INTO creative_work_projects VALUES(1,'active'),(2,'planning'),(3,'archived'),(4,'active');
 INSERT INTO creative_project_production_runs VALUES(1,'reviewed','pieces',10,8),(2,'reviewed','pieces',NULL,2),(2,'reviewed','grams',500,400),(2,'reviewed',NULL,20,10),(1,'void','pieces',999,999),(3,'reviewed','pieces',999,999),(4,'reviewed','pieces',999,999);`);
 const units=db.prepare(portfolioRunsSql).all(0,3);
 const projects=[{project_status:'active'},{project_status:'planning'}],work=[{operation_count:2,blocked_operations:1,recorded_minutes:20,known_open_planned_minutes:60,open_estimates_complete:true},{operation_count:null,recorded_minutes:null,open_estimates_complete:false}];
 const p=portfolioSummary(projects,work,units,{total:3,hasMore:true});
 assert.equal(p.full_project_scope,false);assert.equal(p.blocked_projects,1);assert.equal(p.unknown_operation_projects,1);assert.equal(p.recorded_labour_minutes.value,20);assert.equal(p.recorded_labour_minutes.missing_projects,1);
 assert.deepEqual(p.reviewed_run_quantities.find(x=>x.unit==='pieces'),{unit:'pieces',run_count:2,known_actual:10,known_accepted:10,missing_actual:1,missing_accepted:0});
 assert.equal(p.reviewed_run_quantities.find(x=>x.unit==='grams').known_actual,500);assert.equal(p.reviewed_run_quantities.find(x=>x.unit===null).known_actual,null);assert.equal(p.financial_totals_verified,false);
 assert.equal(portfolioSummary([],[],[],{total:0}).recorded_labour_minutes.value,null);
 }finally{db.close();}
});

test('809 management review scopes actual SQL and never claims closure',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE creative_work_projects(creative_work_project_id INTEGER PRIMARY KEY,project_status TEXT);
 CREATE TABLE maker_quality_attempts(maker_quality_attempt_id INTEGER,creative_work_project_id INTEGER,outcome TEXT,safety_state TEXT);
 CREATE TABLE maker_quality_release_reviews(maker_quality_release_review_id INTEGER,maker_quality_attempt_id INTEGER,decision TEXT);
 CREATE TABLE maker_project_cost_reviews(creative_work_project_id INTEGER);
 CREATE TABLE creative_project_manufacturing_lifecycles(creative_work_project_id INTEGER,custom_request_id INTEGER);
 INSERT INTO creative_work_projects VALUES(1,'active'),(2,'active'),(3,'archived'),(4,'active');
 INSERT INTO maker_quality_attempts VALUES(1,1,'first_quality','safe'),(2,1,'reject','unsafe'),(3,1,'second_quality','safe'),(4,4,'first_quality','unsafe');
 INSERT INTO maker_quality_release_reviews VALUES(1,1,'approved_for_sale'),(2,1,'hold'),(3,3,'approved_for_sale');
 INSERT INTO maker_project_cost_reviews VALUES(1),(4);
 INSERT INTO creative_project_manufacturing_lifecycles VALUES(1,9),(1,9),(4,12);`);
 const e=db.prepare(managementReviewSql([1,2,3])).all(1,2,3);assert.equal(e.length,2);assert.equal(e[0].quality_review_candidates,1);assert.equal(e[0].historical_failures,1);assert.equal(e[0].commission_links,1);
 const projects=[{creative_work_project_id:1,project_title:'A'},{creative_work_project_id:2,project_title:'B'}],work=[{creative_work_project_id:1,operation_count:2,open_operations:1,blocked_operations:1,maintenance_conflicts:0,open_estimates_complete:true,recorded_deadline:null}],ledgers=new Map([[1,{state:'REVIEW_REQUIRED',exceptions:2,truncated:false}]]);
 const r=managementReview(projects,work,e,ledgers,{partial:true});
 assert.equal(r.partial,true);assert.equal(r.projects_with_signals,2);assert.equal(r.projects[0].historical_quality_failures,1);
 for(const code of ['BLOCKED_OPERATIONS','DEADLINE_REVIEW','QUALITY_REVIEW_CANDIDATES','COMMISSION_HANDOFF_REVIEW','LEDGER_REVIEW_REQUIRED'])assert.ok(r.projects[0].signals.some(s=>s.code===code),code);
 assert.ok(r.projects[1].signals.some(s=>s.code==='LEDGER_READ_UNAVAILABLE'));assert.ok(r.projects[1].signals.some(s=>s.code==='COST_REVIEW_MISSING'));assert.equal(r.closure_verified,false);
 }finally{db.close()}
});
