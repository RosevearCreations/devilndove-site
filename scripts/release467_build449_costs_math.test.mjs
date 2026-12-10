import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCostProjection,ledgerReviewSql,reconcileLedger} from '../functions/api/admin/_lib/projectCosting.mjs';
const extras={packaging_cents:300,consumables_cents:100,rework_cents:0,finishing_cents:0,outside_service_cents:0};

test('good one-off compares reviewed plan, real materials, labour and machine with optional CAD margin',()=>{
 const result=projectCostProjection({review:{labour_rate_cents_per_hour:2000,machine_rate_cents_per_hour:5000,machine_minutes:30,
  overhead_cents:200,proposed_price_cents:10000,pricing_quantity:1,...extras},planned:{line_count:1,valued_lines:1,estimated_cents:1500},
  actual:{post_count:1,valued_posts:1,actual_cents:1200,scrap_cents:200},time:{time_rows:1,actual_minutes:60},production:{},quality:{}});
 assert.equal(result.total_cost_cents,6300);
 assert.equal(result.planned_bom_estimate_cents,1500);
 assert.equal(result.project_profit_estimate_cents,3700);
 assert.equal(result.gross_margin_percent,37);
 assert.equal(result.scrap_is_in_materials_not_additive,true);
 assert.equal(result.pricing_does_not_book_revenue,true);
});
test('failed batch has a real cost, scrap is only attributed and no phantom sale or margin',()=>{
 const result=projectCostProjection({review:{labour_rate_cents_per_hour:2000,machine_rate_cents_per_hour:0,machine_minutes:0,
  packaging_cents:0,consumables_cents:0,rework_cents:1000,finishing_cents:0,outside_service_cents:0,overhead_cents:200,
  pricing_quantity:2},actual:{post_count:2,valued_posts:2,actual_cents:4000,scrap_cents:2000},time:{time_rows:1,actual_minutes:90},
  quality:{failed_attempts:2}});
 assert.equal(result.total_cost_cents,8200);
 assert.equal(result.classified_scrap_cost_cents,2000);
 assert.equal(result.proposed_total_price_cents,null);
 assert.equal(result.project_profit_estimate_cents,null);
 assert.equal(result.failed_attempts,2);
 assert.match(result.warnings.join(' '),/Failed\/reworked/);
});
test('commission: unknown material price or hourly rate blocks total and margin even with a suggested price',()=>{
 const result=projectCostProjection({review:{labour_rate_cents_per_hour:null,machine_rate_cents_per_hour:0,machine_minutes:0,
  packaging_cents:0,consumables_cents:0,rework_cents:0,finishing_cents:0,outside_service_cents:0,overhead_cents:0,
  proposed_price_cents:5000,pricing_quantity:4},actual:{post_count:2,valued_posts:1,actual_cents:2000},time:{time_rows:1,actual_minutes:90}});
 assert.equal(result.total_cost_cents,null);
 assert.equal(result.proposed_total_price_cents,20000);
 assert.equal(result.project_profit_estimate_cents,null);
 assert.ok(result.missing_categories.includes('Actual Inventory materials'));
 assert.ok(result.missing_categories.includes('Hands-on labour'));
});
test('production cost evidence overrides fallback; source minutes and Work Order time are never counted twice',()=>{
 const result=projectCostProjection({review:{no_material_use_confirmed:1,no_labour_confirmed:1,
  labour_rate_cents_per_hour:0,machine_rate_cents_per_hour:6000,machine_minutes:10,
  packaging_cents:900,consumables_cents:0,rework_cents:0,finishing_cents:0,outside_service_cents:0,overhead_cents:0,
  proposed_price_cents:null},production:{machine_minutes:20,packaging_cents:100,prototype_waste_cents:500},
  actual:{post_count:0,valued_posts:0},time:{time_rows:0,actual_minutes:0}});
 assert.equal(result.total_cost_cents,2100);
 assert.equal(result.prototype_waste_evidence_cents,500);
 assert.equal(result.proposed_total_price_cents,null);
 assert.equal(result.components.find(x=>x.label==='Packaging').amount_cents,100);
});
test('private therapeutic work can explicitly record zero uses and no suggested selling price',()=>{
 const result=projectCostProjection({review:{no_material_use_confirmed:1,no_labour_confirmed:1,labour_rate_cents_per_hour:0,
  machine_rate_cents_per_hour:0,machine_minutes:0,packaging_cents:0,consumables_cents:0,rework_cents:0,
  finishing_cents:0,outside_service_cents:0,overhead_cents:0},actual:{post_count:0},time:{time_rows:0}});
 assert.equal(result.total_cost_cents,0);
 assert.equal(result.proposed_unit_price_cents,null);
 assert.equal(result.project_profit_estimate_cents,null);
});

test('780 cost variance and time preserve unknown and suppress private/failed profit',()=>{
 const review={scenario_kind:'private_learning',labour_rate_cents_per_hour:2000,machine_rate_cents_per_hour:1000,machine_minutes:0,
 overhead_cents:0,proposed_price_cents:5000,...extras};
 const planned={line_count:1,valued_lines:1,estimated_cents:1000},actual={post_count:1,valued_posts:1,actual_cents:1300};
 const time={time_rows:1,valued_time_rows:1,actual_minutes:60};
 const good=projectCostProjection({review,planned,actual,time});
 assert.equal(good.material_variance_cents,300);assert.equal(good.labour_minutes,60);assert.equal(good.project_profit_estimate_cents,null);
 const partial=projectCostProjection({review:{...review,scenario_kind:'commission'},planned,actual,time:{time_rows:2,valued_time_rows:1,actual_minutes:60},
 production:{evidence_rows:2,packaging_cents_count:1,packaging_cents:100,machine_minutes_count:1,machine_minutes:20}});
 assert.equal(partial.labour_minutes,null);assert.equal(partial.machine_minutes,null);assert.equal(partial.total_cost_cents,null);
 assert.ok(partial.missing_categories.includes('Packaging'));assert.equal(partial.gross_margin_percent,null);
 const missing=projectCostProjection({review,planned:{...planned,valued_lines:0},actual,time});
 assert.equal(missing.material_variance_cents,null);
});
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('780 canonical SQL excludes reversals and keeps missing inventory price or invalid conversion visible',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec("CREATE TABLE maker_project_bom_lines(maker_project_bom_line_id INTEGER,creative_work_project_id INTEGER,site_item_inventory_id INTEGER,usage_units_per_stock_unit_snapshot REAL,planned_usage_quantity REAL,line_status TEXT);CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER,unit_cost_cents INTEGER);CREATE TABLE creative_project_inventory_posts(creative_project_inventory_post_id INTEGER,creative_work_project_id INTEGER,site_item_inventory_id INTEGER,stock_quantity_consumed REAL,posting_status TEXT);CREATE TABLE maker_project_bom_actual_links(creative_project_inventory_post_id INTEGER UNIQUE,maker_project_bom_line_id INTEGER,scrap_usage_quantity REAL);CREATE TABLE creative_project_inventory_reversals(creative_project_inventory_post_id INTEGER);INSERT INTO site_item_inventory VALUES(1,500);INSERT INTO maker_project_bom_lines VALUES(1,17,1,2,4,'planned'),(2,17,99,1,1,'planned'),(3,17,1,0,2,'planned'),(4,18,1,1,4,'planned');INSERT INTO creative_project_inventory_posts VALUES(1,17,1,2,'posted'),(2,17,99,1,'posted'),(3,17,1,4,'posted'),(4,18,1,8,'posted'),(5,17,1,5,'reversed');INSERT INTO creative_project_inventory_reversals VALUES(3);INSERT INTO maker_project_bom_actual_links VALUES(1,1,1);");
 const src=readFileSync(new URL('../functions/api/admin/project-costs.js',import.meta.url),'utf8');
 const queries=[...src.matchAll(/db\.prepare\(\x60([\s\S]*?)\x60\)/g)].map(m=>m[1]);
 const plan=db.prepare(queries.find(q=>q.includes('valued_lines'))).get(17);
 const actual=db.prepare(queries.find(q=>q.includes('valued_posts'))).get(17);
 assert.equal(plan.line_count,3);assert.equal(plan.valued_lines,1);assert.equal(plan.estimated_cents,1000);
 assert.equal(actual.post_count,2);assert.equal(actual.valued_posts,1);assert.equal(actual.actual_cents,1000);assert.equal(actual.scrap_cents,250);
 assert.equal(projectCostProjection({planned:plan,actual}).material_variance_cents,null);
 }finally{db.close();}
});

test('797 ledger evidence preserves original unit, validates reversals and isolates project scope',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE creative_project_inventory_posts(creative_project_inventory_post_id INTEGER PRIMARY KEY,creative_work_project_id,site_item_inventory_id,posting_status,stock_quantity_consumed,previous_on_hand_quantity,new_on_hand_quantity);
 CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER PRIMARY KEY,item_name,stock_unit_label,unit_cost_cents);
 CREATE TABLE creative_project_inventory_reversals(creative_project_inventory_post_id,creative_work_project_id,site_item_inventory_id,stock_quantity_restored,previous_on_hand_quantity,new_on_hand_quantity);
 CREATE TABLE creative_project_inventory_usage_details(creative_project_inventory_post_id,stock_quantity_consumed,usage_quantity_consumed,usage_unit_label,stock_unit_label);
 CREATE TABLE maker_project_bom_actual_links(creative_project_inventory_post_id,maker_project_bom_line_id);
 CREATE TABLE maker_project_bom_lines(maker_project_bom_line_id,creative_work_project_id,site_item_inventory_id,inventory_purchase_lot_id);
 CREATE TABLE inventory_purchase_lots(inventory_purchase_lot_id,site_item_inventory_id);
 INSERT INTO site_item_inventory VALUES(1,'Fixture','bottle',500);
 INSERT INTO creative_project_inventory_posts VALUES(1,17,1,'posted',2,10,8),(2,17,1,'reversed',2,8,6),(3,17,1,'reversed',2,6,4),(4,18,1,'posted',9,10,1),(5,17,1,'posted',2,4,2);
 INSERT INTO creative_project_inventory_usage_details VALUES(1,2,20,'ml','bottle'),(2,2,20,'ml','bottle'),(3,2,20,'ml','bottle'),(5,2,20,'ml','kg');
 INSERT INTO creative_project_inventory_reversals VALUES(2,17,1,2,6,8),(3,18,1,2,4,6);
 INSERT INTO maker_project_bom_actual_links VALUES(1,11);
 INSERT INTO maker_project_bom_lines VALUES(11,17,1,20);
 INSERT INTO inventory_purchase_lots VALUES(20,1);`);
 const result=reconcileLedger(db.prepare(ledgerReviewSql).all(17)),by=id=>result.entries.find(x=>x.post_id===id);
 assert.equal(result.entries.length,4);assert.equal(result.exceptions,2);assert.equal(by(1).current_cost_estimate_cents,1000);assert.equal(by(1).planned_lot_id,20);assert.equal(by(2).state,'REVERSED_HISTORY');assert.equal(by(2).current_cost_estimate_cents,null);assert.ok(by(3).reasons.includes('REVERSAL_MISMATCH'));assert.ok(by(5).reasons.includes('STOCK_UNIT_OR_ITEM_CHANGED'));assert.equal(result.financial_ledger_verified,false);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM creative_project_inventory_posts').get().n,5);
 }finally{db.close()}
});
