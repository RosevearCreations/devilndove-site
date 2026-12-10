// Build 449: transparent CAD estimates only. Pure functions, no financial or stock writes.
const cents=x=>x===null||x===undefined||!Number.isFinite(Number(x))?null:Math.round(Number(x));
const money=x=>{const n=cents(x);return n===null||n<0?null:n;};
const amount=(source,field)=>source&&source[field]!==undefined?money(source[field]):null;
const selected=(source,override)=>source!==null?source:override;
const component=(label,value,source,detail)=>({label,amount_cents:value,known:value!==null,source,detail});

/** Price is optional and per unit. Unknown input never becomes zero by default. */
export function projectCostProjection({review={},planned={},actual={},time={},production={},quality={}}={}){
 const knownPosts=Number(actual.valued_posts||0),postCount=Number(actual.post_count||0),
   materialKnown=postCount>0&&knownPosts===postCount&&actual.actual_cents!=null,
   plannedCount=Number(planned.line_count||0),plannedKnown=plannedCount>0&&Number(planned.valued_lines||0)===plannedCount,
   material=materialKnown?money(actual.actual_cents):postCount===0&&review.no_material_use_confirmed===1?0:null;
 const timeEntries=Number(time.time_rows||0),workMinutes=money(time.actual_minutes),
   labourMinutes=timeEntries>0?(Number(time.valued_time_rows??timeEntries)===timeEntries?workMinutes:null):review.no_labour_confirmed===1?0:null;
 const partial=f=>production[f+'_count']>0&&production[f+'_count']<production.evidence_rows;
 const labourRate=money(review.labour_rate_cents_per_hour),machineRate=money(review.machine_rate_cents_per_hour);
 const labour=labourMinutes!==null&&labourRate!==null?Math.round(labourMinutes*labourRate/60):null;
 const machineMinutes=partial('machine_minutes')?null:production.machine_minutes!==null&&production.machine_minutes!==undefined?
   Number(production.machine_minutes):review.machine_minutes===null||review.machine_minutes===undefined?null:Number(review.machine_minutes);
 const machine=machineMinutes!==null&&machineRate!==null?Math.round(machineMinutes*machineRate/60):null;
 const extras=[
  ['Packaging','packaging_cents'],['Consumables','consumables_cents'],['Rework (excluding material already posted)','rework_cents'],
  ['Finishing','finishing_cents'],['Outside services','outside_service_cents']
 ].map(([label,field])=>{
  const productionAmount=amount(production,field),manual=amount(review,field);
  return component(label,partial(field)?null:selected(productionAmount,manual),partial(field)?'Partial production evidence':productionAmount!==null?'Production cost evidence':manual!==null?'Reviewed fallback':'Missing',
   productionAmount!==null&&manual!==null?'Production source takes precedence; fallback is not added.':null);
 });
 const components=[
  component('Actual Inventory materials',material,postCount?'Canonical posted Inventory receipts':review.no_material_use_confirmed===1?'Reviewed no-use':'Missing',
   'Reversed/returned posts excluded. Current Inventory unit cost is an estimate, not an immutable purchase price.'),
  component('Hands-on labour',labour,timeEntries?'Work Order time × reviewed hourly rate':'Reviewed no-work × hourly rate / missing time',null),
  component('Machine runtime',machine,production.machine_minutes!=null?'Production machine minutes × reviewed hourly rate':'Reviewed machine minutes × hourly rate',null),
  ...extras,component('Overhead allocation',amount(review,'overhead_cents'),review.overhead_cents!=null?'Reviewed project allocation':'Missing',null)
 ];
 const missing=components.filter(x=>!x.known).map(x=>x.label),knownSubtotal=components.reduce((n,x)=>n+(x.amount_cents??0),0),
   total=missing.length?null:knownSubtotal,quantity=Number.isSafeInteger(Number(review.pricing_quantity))&&Number(review.pricing_quantity)>0?Number(review.pricing_quantity):1,
   unitCost=total===null?null:Math.round(total/quantity),price=amount(review,'proposed_price_cents'),
   proposedRevenue=price===null?null:price*quantity,privateWork=review.scenario_kind==='private_learning'||review.scenario_kind==='failed_batch',profit=privateWork||total===null||proposedRevenue===null?null:proposedRevenue-total,
   margin=profit===null||proposedRevenue===0?null:Math.round(profit/proposedRevenue*10000)/100;
 const flags=[];
 if(postCount>knownPosts)flags.push(`${postCount-knownPosts} actual Inventory posting(s) have no known unit cost.`);
 if(plannedCount>Number(planned.valued_lines||0))flags.push('Some planned BOM supplies have no current unit cost.');
 if(postCount&&review.no_material_use_confirmed===1)flags.push('Material posts now exist; the old no-material assertion is overridden.');
 if(timeEntries&&review.no_labour_confirmed===1)flags.push('Recorded labour now exists; the old no-labour assertion is overridden.');
 if(Number(quality.failed_attempts||0)>0)flags.push('Failed/reworked attempts require owner allocation review; scrap is within consumed materials, never an extra charge.');
 if(Number(production.prototype_waste_cents||0)>0)flags.push('Prototype waste evidence is shown separately and excluded from the additive total to avoid double charging posted materials.');
 const plan=plannedKnown?money(planned.estimated_cents):null;
 return {currency:'CAD',scenario_kind:review.scenario_kind??null,private_or_failed:privateWork,material_variance_cents:plan===null||material===null?null:material-plan,labour_minutes:labourMinutes,machine_minutes:machineMinutes,components,missing_categories:missing,complete:missing.length===0,known_subtotal_cents:knownSubtotal,
  total_cost_cents:total,planned_bom_estimate_cents:plan,actual_inventory_estimate_cents:material,
  planned_line_count:plannedCount,actual_post_count:postCount,unit_cost_cents:unitCost,pricing_quantity:quantity,
  proposed_unit_price_cents:price,proposed_total_price_cents:proposedRevenue,project_profit_estimate_cents:profit,
  gross_margin_percent:margin,prototype_waste_evidence_cents:amount(production,'prototype_waste_cents'),
  classified_scrap_cost_cents:amount(actual,'scrap_cents'),failed_attempts:Number(quality.failed_attempts||0),
  sale_eligibility:privateWork?'Private learning / failed batch: costing only, no profit estimate':'Not assessed: quality/commerce approval remains separate',warnings:flags,
  pricing_does_not_book_revenue:true,no_journal_no_payroll_no_inventory_no_provider_actions:true,
  overlapping_work_order_and_creative_time_not_added:true,scrap_is_in_materials_not_additive:true};
}

// Build 797: one source row per post; scalar counts avoid multiplicative joins.
export const ledgerReviewSql=`SELECT p.creative_project_inventory_post_id AS post_id,p.site_item_inventory_id AS item_id,
 p.posting_status,p.stock_quantity_consumed,p.previous_on_hand_quantity,p.new_on_hand_quantity,
 i.item_name,i.stock_unit_label AS current_stock_unit,i.unit_cost_cents AS current_unit_cost_cents,
 (SELECT COUNT(*) FROM creative_project_inventory_reversals v WHERE v.creative_project_inventory_post_id=p.creative_project_inventory_post_id) reversal_count,
 (SELECT COUNT(*) FROM creative_project_inventory_reversals v WHERE v.creative_project_inventory_post_id=p.creative_project_inventory_post_id AND v.creative_work_project_id=p.creative_work_project_id AND v.site_item_inventory_id=p.site_item_inventory_id AND ABS(v.stock_quantity_restored-p.stock_quantity_consumed)<0.000000001 AND ABS(v.new_on_hand_quantity-v.previous_on_hand_quantity-v.stock_quantity_restored)<0.000000001) matching_reversals,
 (SELECT COUNT(*) FROM creative_project_inventory_usage_details u WHERE u.creative_project_inventory_post_id=p.creative_project_inventory_post_id) usage_count,
 (SELECT COUNT(*) FROM creative_project_inventory_usage_details u WHERE u.creative_project_inventory_post_id=p.creative_project_inventory_post_id AND ABS(u.stock_quantity_consumed-p.stock_quantity_consumed)<0.000000001 AND u.usage_quantity_consumed>0 AND LENGTH(TRIM(COALESCE(u.usage_unit_label,'')))>0 AND LENGTH(TRIM(COALESCE(u.stock_unit_label,'')))>0) matching_usage,
 (SELECT u.stock_unit_label FROM creative_project_inventory_usage_details u WHERE u.creative_project_inventory_post_id=p.creative_project_inventory_post_id LIMIT 1) posted_stock_unit,
 (SELECT COUNT(*) FROM maker_project_bom_actual_links a WHERE a.creative_project_inventory_post_id=p.creative_project_inventory_post_id) bom_count,
 (SELECT COUNT(*) FROM maker_project_bom_actual_links a JOIN maker_project_bom_lines b ON b.maker_project_bom_line_id=a.maker_project_bom_line_id AND b.creative_work_project_id=p.creative_work_project_id AND b.site_item_inventory_id=p.site_item_inventory_id WHERE a.creative_project_inventory_post_id=p.creative_project_inventory_post_id) matching_bom,
 (SELECT l.inventory_purchase_lot_id FROM maker_project_bom_actual_links a JOIN maker_project_bom_lines b ON b.maker_project_bom_line_id=a.maker_project_bom_line_id AND b.creative_work_project_id=p.creative_work_project_id AND b.site_item_inventory_id=p.site_item_inventory_id JOIN inventory_purchase_lots l ON l.inventory_purchase_lot_id=b.inventory_purchase_lot_id AND l.site_item_inventory_id=p.site_item_inventory_id WHERE a.creative_project_inventory_post_id=p.creative_project_inventory_post_id LIMIT 1) planned_lot_id
 FROM creative_project_inventory_posts p LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=p.site_item_inventory_id WHERE p.creative_work_project_id=? ORDER BY p.creative_project_inventory_post_id DESC LIMIT 101`;
export function reconcileLedger(rows){
 const entries=rows.slice(0,100).map(r=>{
 const reasons=[],q=r.stock_quantity_consumed,valid=n=>typeof n==='number'&&Number.isFinite(n),equal=(a,b)=>valid(a)&&valid(b)&&Math.abs(a-b)<1e-9;
 if(!valid(q)||q<=0||!valid(r.previous_on_hand_quantity)||!valid(r.new_on_hand_quantity)||!equal(r.previous_on_hand_quantity-r.new_on_hand_quantity,q))reasons.push('POST_QUANTITY_MISMATCH');
 if(!['posted','reversed'].includes(r.posting_status))reasons.push('UNKNOWN_POST_STATUS');
 if(r.reversal_count>1||r.reversal_count!==r.matching_reversals||((r.posting_status==='reversed')!==(r.reversal_count===1)))reasons.push('REVERSAL_MISMATCH');
 if(r.usage_count!==1||r.matching_usage!==1)reasons.push('USAGE_EVIDENCE_MISSING_OR_MISMATCH');
 if(r.bom_count!==r.matching_bom||r.bom_count>1)reasons.push('BOM_LINK_MISMATCH');
 if(!r.item_name||!r.posted_stock_unit||r.posted_stock_unit!==r.current_stock_unit)reasons.push('STOCK_UNIT_OR_ITEM_CHANGED');
 const price=r.current_unit_cost_cents,estimate=valid(price)&&price>0&&valid(q)&&q>0&&Number.isSafeInteger(Math.round(q*price))&&r.posted_stock_unit&&r.posted_stock_unit===r.current_stock_unit?Math.round(q*price):null;
 if(r.posting_status==='posted'&&estimate===null)reasons.push('CURRENT_PRICE_UNKNOWN');
 return {post_id:r.post_id,item_id:r.item_id,item_name:r.item_name,posted_stock_unit:r.usage_count===1?r.posted_stock_unit:null,quantity:valid(q)?q:null,
 reversal_count:r.reversal_count,planned_lot_id:r.bom_count===1&&r.matching_bom===1?r.planned_lot_id:null,
 state:reasons.length?'REVIEW_REQUIRED':r.posting_status==='reversed'?'REVERSED_HISTORY':'MATCHED_LOCAL_FIELDS',reasons,
 current_cost_estimate_cents:r.posting_status==='posted'&&!reasons.length?estimate:null};
 });
 const truncated=rows.length>100,exceptions=entries.filter(e=>e.state==='REVIEW_REQUIRED').length;
 return {build:797,state:truncated||exceptions?'REVIEW_REQUIRED':entries.length?'MATCHED_LOCAL_FIELDS':'NO_POSTS',truncated,exceptions,entries,actual_lot_verified:false,original_movement_verified:false,financial_ledger_verified:false,immutable_purchase_cost_verified:false};
}
