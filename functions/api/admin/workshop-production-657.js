import {dependencyForecast} from './_lib/crossProjectCapacity.js';
/** Release 467 Build 657: additive, private workshop lifecycle REVIEW ledger.
 * Reads actual Creative Process projects/events/outputs. Never mutates those
 * canonical sources, inventory, Products, customers or Master Shell contracts. */
import {getDb,jsonResponse} from '../_lib/adminAudit.js';
import {verifiedAdminFromModule} from '../_lib/verifiedAdmin398.mjs';
import {POLICY,STAGES,QA,PURPOSES,normalizeWorkshopReview,assertSourceEvent,
  decodeJournal,currentReview} from '../_lib/workshopLifecycle657.mjs';

const PREFIX='site.admin.workshop_production.v657.';
const respond=(x,status=200)=>jsonResponse({build:657,...x,policy:POLICY},status,
  {'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'});
const rows=r=>Array.isArray(r?.results)?r.results:[];
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
async function hash(value){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))));}
function permitted(ctx){const admin=verifiedAdminFromModule(ctx),db=getDb(ctx.env);
  if(!admin)return {response:respond({ok:false,error:'Verified active Creators Admin required.'},401)};
  if(!db)return {response:respond({ok:false,error:'Original workshop source database unavailable.'},503)};
  return {admin,db};}
function projectId(value){const s=String(value??'');if(!/^[1-9]\d{0,9}$/.test(s))return 0;
  const n=Number(s);return Number.isSafeInteger(n)&&n<=1e9?n:0;}
async function loadSource(db,id){
 const project=await db.prepare(`SELECT creative_work_project_id,project_key,project_title,
   project_type,project_status,privacy_status,rights_status,product_id,
   summary,started_at,completed_at,updated_at FROM creative_work_projects
   WHERE creative_work_project_id=? AND COALESCE(project_status,'')<>'archived' LIMIT 1`).bind(id).first();
 if(!project)return null;
 const events=rows(await db.prepare(`SELECT creative_work_event_id,event_type,event_title,event_notes,
   occurred_at,entry_status FROM creative_work_events
   WHERE creative_work_project_id=? AND COALESCE(entry_status,'active')='active'
   ORDER BY creative_work_event_id DESC LIMIT 40`).bind(id).all());
 const outputs=rows(await db.prepare(`SELECT creative_work_output_id,output_key,output_label,
   output_status,approval_status,updated_at FROM creative_work_outputs
   WHERE creative_work_project_id=? ORDER BY creative_work_output_id DESC LIMIT 40`).bind(id).all());
 const counts=await db.prepare(`SELECT COUNT(*) AS event_count FROM creative_work_events
   WHERE creative_work_project_id=? AND COALESCE(entry_status,'active')='active'`).bind(id).first();
 const total_events=Math.max(0,Number(counts?.event_count??0));
 const source_revision=await hash({project,events,outputs,total_events,review_scope:'latest_40_active_source_events_and_outputs'});
 return {project,events,outputs,total_events,source_revision,event_list_truncated:total_events>40,
   authoritative_project_status:project.project_status,
   source_note:'Project and timeline remain canonical Creative Process records. Review decisions do not change them.'};
}
// Build 774 planning snapshot: canonical sources, explicit read, no reservation or completion authority.
async function productionPlan(db,id){
 const project=await db.prepare("SELECT creative_work_project_id,project_title,project_status,project_type FROM creative_work_projects WHERE creative_work_project_id=? AND COALESCE(project_status,'')<>'archived' LIMIT 1").bind(id).first();
 if(!project)return null;
 const now=new Date(),from=now.toISOString().slice(0,19)+'Z',to=new Date(now.getTime()+30*86400000).toISOString().slice(0,19)+'Z';
 const [ops,resources,calendar,recipes,forecast,equipment,dependencies,deadline]=await Promise.all([
  db.prepare(`SELECT o.creative_project_operation_id,o.operation_order,o.operation_title,o.plan_status,o.planned_duration_minutes,p.process_name,
   COALESCE((SELECT e.to_status FROM creative_work_order_events e WHERE e.creative_work_project_id=o.creative_work_project_id AND e.creative_project_operation_id=o.creative_project_operation_id AND e.event_kind='transition' ORDER BY e.creative_work_order_event_id DESC LIMIT 1),'not_started') work_status
   FROM creative_project_operations o LEFT JOIN inventory_processes p ON p.inventory_process_id=o.inventory_process_id
   WHERE o.creative_work_project_id=? AND o.plan_status<>'retired' ORDER BY o.operation_order,o.creative_project_operation_id LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT r.creative_project_operation_id,r.resource_role,r.planned_quantity,r.planned_unit,i.item_name,i.is_active
   FROM creative_project_operation_resources r JOIN creative_project_operations o ON o.creative_project_operation_id=r.creative_project_operation_id
   LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=r.site_item_inventory_id
   WHERE o.creative_work_project_id=? AND o.plan_status<>'retired' ORDER BY o.operation_order,r.creative_project_operation_resource_id LIMIT 81`).bind(id).all(),
  db.prepare(`SELECT e.creative_resource_calendar_entry_id,e.entry_kind,e.title,e.starts_at_utc,e.ends_at_utc,e.override_conflict,i.item_name AS resource_name
   FROM creative_resource_calendar_entries e LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=e.resource_site_item_inventory_id
   WHERE e.creative_work_project_id=? AND e.entry_status='active' AND e.starts_at_utc<? AND e.ends_at_utc>?
   ORDER BY e.starts_at_utc,e.creative_resource_calendar_entry_id LIMIT 41`).bind(id,to,from).all(),
  db.prepare(`SELECT v.workshop_knowledge_recipe_version_id,v.workshop_knowledge_entry_id,v.version_number,k.title,v.generalization_status,v.approved_at,
   CASE WHEN v.source_creative_work_project_id=? THEN 'source_project' ELSE 'related_process' END AS relationship
   FROM workshop_knowledge_recipe_versions v JOIN workshop_knowledge_entries k ON k.workshop_knowledge_entry_id=v.workshop_knowledge_entry_id
   WHERE v.recipe_state='approved' AND k.review_status='approved' AND (v.source_creative_work_project_id=? OR EXISTS(
   SELECT 1 FROM workshop_knowledge_recipe_processes rp JOIN creative_project_operations o ON o.inventory_process_id=rp.inventory_process_id
   WHERE rp.workshop_knowledge_recipe_version_id=v.workshop_knowledge_recipe_version_id AND o.creative_work_project_id=? AND o.plan_status<>'retired'))
   ORDER BY v.approved_at DESC,v.workshop_knowledge_recipe_version_id DESC LIMIT 21`).bind(id,id,id).all(),
  db.prepare(`WITH demand AS (
   SELECT b.site_item_inventory_id,COUNT(*) line_count,
    COUNT(CASE WHEN b.usage_units_per_stock_unit_snapshot>0 AND b.planned_usage_quantity>0
     AND b.stock_unit_label_snapshot=i.stock_unit_label THEN 1 END) valid_lines,
    SUM(CASE WHEN b.usage_units_per_stock_unit_snapshot>0 AND b.planned_usage_quantity>0
     AND b.stock_unit_label_snapshot=i.stock_unit_label THEN b.planned_usage_quantity/b.usage_units_per_stock_unit_snapshot END) gross_stock_demand
   FROM maker_project_bom_lines b LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=b.site_item_inventory_id
   WHERE b.creative_work_project_id=? AND b.line_status='planned' GROUP BY b.site_item_inventory_id),
  allocation AS (SELECT site_item_inventory_id,SUM(original_stock_quantity-released_stock_quantity) own_reserved
   FROM creative_project_material_reservations WHERE creative_work_project_id=? GROUP BY site_item_inventory_id),
  lead AS (SELECT LOWER(TRIM(supplier_name)) supplier_key,COUNT(*) sample_count,
   AVG(julianday(received_completed_at)-julianday(ordered_applied_at)) observed_days
   FROM supplier_purchase_orders WHERE status='received' AND julianday(received_completed_at)>=julianday(ordered_applied_at)
   AND julianday(received_completed_at)>=julianday('now','-365 days') GROUP BY LOWER(TRIM(supplier_name)))
  SELECT d.*,i.item_name,i.source_type,i.is_active,i.stock_unit_label,i.on_hand_quantity,i.reserved_quantity,i.incoming_quantity,
   i.reorder_level,i.do_not_reorder,i.supplier_name,i.unit_cost_cents,COALESCE(a.own_reserved,0) own_reserved,
   l.sample_count,l.observed_days
  FROM demand d LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=d.site_item_inventory_id
  LEFT JOIN allocation a ON a.site_item_inventory_id=d.site_item_inventory_id
  LEFT JOIN lead l ON l.supplier_key=LOWER(TRIM(i.supplier_name)) ORDER BY d.site_item_inventory_id LIMIT 41`).bind(id,id).all(),
  db.prepare(`SELECT i.site_item_inventory_id,i.item_name,i.is_active,i.do_not_reuse,p.lifecycle_status,p.condition_status,p.last_service_at,p.next_service_at,p.service_interval_days,
   s.condition_status site_condition,s.last_inspected_at,s.next_service_due_at,
   (SELECT MAX(e.occurred_at) FROM inventory_tool_lifecycle_events e WHERE e.site_item_inventory_id=i.site_item_inventory_id AND e.event_type='calibration' AND datetime(e.occurred_at)<=datetime('now')) last_calibration_event,
   (SELECT c.result FROM maker_tool_safety_checks c WHERE c.site_item_inventory_id=i.site_item_inventory_id AND c.check_kind='calibration' ORDER BY c.maker_tool_safety_check_id DESC LIMIT 1) calibration_result,
   (SELECT c.created_at FROM maker_tool_safety_checks c WHERE c.site_item_inventory_id=i.site_item_inventory_id AND c.check_kind='calibration' ORDER BY c.maker_tool_safety_check_id DESC LIMIT 1) calibration_checked_at,
   (SELECT COUNT(*) FROM site_inventory_usage_movements u WHERE u.site_item_inventory_id=i.site_item_inventory_id) usage_event_count,
   (SELECT MAX(u.created_at) FROM site_inventory_usage_movements u WHERE u.site_item_inventory_id=i.site_item_inventory_id) last_usage_at,
   (SELECT COUNT(*) FROM creative_resource_calendar_entries e WHERE e.resource_site_item_inventory_id=i.site_item_inventory_id AND e.entry_status='active' AND e.entry_kind IN ('maintenance','resource_hold') AND e.starts_at_utc<? AND e.ends_at_utc>?) upcoming_blocks,
   (SELECT COUNT(*) FROM creative_resource_calendar_entries b WHERE b.resource_site_item_inventory_id=i.site_item_inventory_id AND b.creative_work_project_id=? AND b.entry_kind='project_booking' AND b.entry_status='active' AND b.starts_at_utc<? AND b.ends_at_utc>? AND EXISTS(
    SELECT 1 FROM creative_resource_calendar_entries h WHERE h.resource_site_item_inventory_id=i.site_item_inventory_id AND h.entry_status='active' AND h.entry_kind IN ('maintenance','resource_hold') AND h.starts_at_utc<b.ends_at_utc AND h.ends_at_utc>b.starts_at_utc)) conflicting_bookings
   FROM site_item_inventory i LEFT JOIN inventory_tool_lifecycle_profiles p ON p.site_item_inventory_id=i.site_item_inventory_id
   LEFT JOIN site_tool_lifecycle_profiles s ON s.site_item_inventory_id=i.site_item_inventory_id
   WHERE LOWER(TRIM(COALESCE(i.source_type,'')))='tool' AND (EXISTS(SELECT 1 FROM creative_project_operation_resources x JOIN creative_project_operations o ON o.creative_project_operation_id=x.creative_project_operation_id WHERE x.site_item_inventory_id=i.site_item_inventory_id AND o.creative_work_project_id=? AND o.plan_status<>'retired') OR EXISTS(
    SELECT 1 FROM creative_resource_calendar_entries b WHERE b.resource_site_item_inventory_id=i.site_item_inventory_id AND b.creative_work_project_id=? AND b.entry_kind='project_booking' AND b.entry_status='active' AND b.starts_at_utc<? AND b.ends_at_utc>?))
   ORDER BY i.site_item_inventory_id LIMIT 41`).bind(to,from,id,to,from,id,id,to,from).all(),
  db.prepare(`SELECT d.creative_project_operation_id,p.creative_project_operation_id matched_predecessor_id,d.dependency_type
   FROM creative_project_operation_dependencies d JOIN creative_project_operations o ON o.creative_project_operation_id=d.creative_project_operation_id
   LEFT JOIN creative_project_operations p ON p.creative_project_operation_id=d.predecessor_operation_id AND p.creative_work_project_id=o.creative_work_project_id AND p.plan_status<>'retired'
   WHERE o.creative_work_project_id=? AND o.plan_status<>'retired' ORDER BY d.creative_project_operation_id,d.predecessor_operation_id LIMIT 301`).bind(id).all(),
  db.prepare(`SELECT MIN(ends_at_utc) recorded_deadline FROM creative_resource_calendar_entries WHERE creative_work_project_id=? AND entry_kind='project_deadline' AND entry_status='active'`).bind(id).all()
 ]);
 const limits=[40,80,40,20,40,40],data=[ops,resources,calendar,recipes,forecast,equipment].map(rows);
 if([ops,resources,calendar,recipes,forecast,equipment,dependencies,deadline].some(x=>x?.success===false||!Array.isArray(x?.results)))throw Error('Incomplete planning source');
 return {project,observed_at:now.toISOString(),from,to,scheduling_build:787,schedule_review:dependencyForecast(data[0].slice(0,40),rows(dependencies).slice(0,300),rows(deadline)[0]?.recorded_deadline,now.getTime(),data[0].length>40||rows(dependencies).length>300),operations:data[0].slice(0,40),resources:data[1].slice(0,80),
   calendar:data[2].slice(0,40),recipes:data[3].slice(0,20),forecast_build:782,
   material_forecast:data[4].slice(0,40).map(r=>{
    const valid=r.source_type==='supply'&&r.is_active===1&&r.valid_lines===r.line_count&&
     [r.gross_stock_demand,r.on_hand_quantity,r.reserved_quantity,r.own_reserved].every(v=>Number.isFinite(v)&&v>=0)&&
     r.own_reserved<=r.reserved_quantity&&r.reserved_quantity<=r.on_hand_quantity;
    const available=valid?r.on_hand_quantity-r.reserved_quantity+r.own_reserved:null;
    const shortage=valid?Math.max(0,r.gross_stock_demand-available):null;
    return {...r,available_for_project:available,gross_shortfall:shortage,
     indicative_shortfall_cost_cents:shortage!==null&&Number.isFinite(r.unit_cost_cents)&&r.unit_cost_cents>0?Math.round(shortage*r.unit_cost_cents):null};
   }),forecast_truncated:data[4].length>40,equipment_build:784,equipment_truncated:data[5].length>40,equipment:data[5].slice(0,40).map(r=>{
    const due=[r.next_service_at,r.next_service_due_at].filter(Boolean).map(v=>String(v).slice(0,10));
    const today=from.slice(0,10),horizon=to.slice(0,10),validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
    const invalid=due.some(v=>!validDate(v)),earliest=invalid?null:due.sort()[0]||null;
    const blocks=[];if(r.is_active!==1||r.do_not_reuse===1||r.lifecycle_status&&r.lifecycle_status!=='active'||['unsafe','damaged','service_due','retired'].includes(r.condition_status)||['out_of_service','retired'].includes(r.site_condition))blocks.push('Equipment state blocks use');
    if(r.conflicting_bookings>0)blocks.push('Booked work overlaps maintenance or hold');
    if(['failed','held'].includes(r.calibration_result))blocks.push('Latest calibration check failed or held');
    if(earliest&&earliest<=today)blocks.push('Service due or overdue');
    const missing=invalid||!earliest||!r.lifecycle_status||!r.condition_status||r.condition_status==='unverified'||!r.site_condition||r.site_condition==='needs_attention'||r.calibration_result!=='passed';
    return {...r,earliest_service_date:earliest,review_state:blocks.length?'HOLD':missing?'REVIEW REQUIRED':earliest<=horizon||r.upcoming_blocks>0?'DUE SOON / SCHEDULE REVIEW':'NO RECORDED BLOCK',review_reasons:blocks,physical_readiness_verified:false};
   }),truncated:data.some((x,i)=>x.length>limits[i]),
   planning_only:true,physical_availability_verified:false,automatic_recipe_application:false};
}
// Build 776: read-only actual production evidence; no inferred completion or stock mutation.
async function productionEvidence(db,id){
 const project=await db.prepare("SELECT creative_work_project_id,project_title,project_status FROM creative_work_projects WHERE creative_work_project_id=? AND COALESCE(project_status,'')<>'archived' LIMIT 1").bind(id).first();
 if(!project)return null;
 const results=await Promise.all([
  db.prepare(`SELECT r.creative_project_production_run_id,run_identifier,run_status,planned_quantity,actual_quantity,accepted_quantity,rework_quantity,scrap_quantity,quantity_unit,reviewed_at,
   (SELECT COUNT(*) FROM creative_project_production_run_qa_checks q WHERE q.creative_project_production_run_id=r.creative_project_production_run_id AND q.qa_status='pass') qa_pass_count,
   (SELECT COUNT(*) FROM creative_project_production_run_qa_checks q WHERE q.creative_project_production_run_id=r.creative_project_production_run_id AND q.qa_status NOT IN ('pass','not_applicable')) qa_exception_count
   FROM creative_project_production_runs r WHERE creative_work_project_id=? ORDER BY creative_project_production_run_id DESC LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT p.creative_project_inventory_post_id,p.posting_status,p.stock_quantity_consumed,i.stock_unit_label,i.item_name,p.created_at,
   (SELECT COUNT(*) FROM creative_project_production_run_material_evidence m JOIN creative_project_production_runs r ON r.creative_project_production_run_id=m.creative_project_production_run_id WHERE m.creative_project_inventory_post_id=p.creative_project_inventory_post_id AND r.creative_work_project_id=p.creative_work_project_id AND r.run_status='reviewed') AS reviewed_run_links
   FROM creative_project_inventory_posts p LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=p.site_item_inventory_id WHERE p.creative_work_project_id=? ORDER BY p.creative_project_inventory_post_id DESC LIMIT 81`).bind(id).all(),
  db.prepare(`SELECT q.creative_project_production_run_id,q.checkpoint_label,q.qa_status,q.checked_at FROM creative_project_production_run_qa_checks q JOIN creative_project_production_runs r ON r.creative_project_production_run_id=q.creative_project_production_run_id WHERE r.creative_work_project_id=? AND r.run_status='reviewed' ORDER BY q.creative_project_production_run_qa_check_id DESC LIMIT 81`).bind(id).all(),
  db.prepare(`SELECT h.creative_project_production_run_id,h.handoff_kind,h.recorded_at,r.custom_request_id,
   o.order_id,o.order_status,o.payment_status,o.fulfillment_type,o.shipping_country,o.currency,
   (SELECT e.event_kind FROM maker_order_fulfillment_evidence e WHERE e.order_id=o.order_id ORDER BY e.evidence_id DESC LIMIT 1) latest_fulfillment_evidence
   FROM creative_project_production_run_handoffs h JOIN creative_project_production_runs r ON r.creative_project_production_run_id=h.creative_project_production_run_id
   LEFT JOIN orders o ON o.order_id=h.order_id AND h.handoff_kind IN ('order','custom_order_draft') AND EXISTS(
     SELECT 1 FROM custom_request_order_status_links l JOIN creative_project_manufacturing_lifecycles m ON m.custom_request_id=l.custom_request_id
     WHERE l.order_id=h.order_id AND l.custom_request_id=r.custom_request_id AND m.creative_work_project_id=r.creative_work_project_id
     AND COALESCE(l.link_status,'active') NOT IN ('void','expired') AND l.voided_at IS NULL AND l.expired_at IS NULL)
   WHERE r.creative_work_project_id=? AND r.run_status='reviewed' ORDER BY h.creative_project_production_run_handoff_id DESC LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT p.creative_project_inventory_post_id,i.item_name,p.posting_status,
   CASE WHEN EXISTS(SELECT 1 FROM creative_project_inventory_reversals v WHERE v.creative_project_inventory_post_id=p.creative_project_inventory_post_id) OR p.posting_status='reversed' THEN 1 ELSE 0 END AS reversed,
   b.maker_project_bom_line_id,b.inventory_purchase_lot_id AS planned_lot_reference,l.lot_code,l.supplier_name,l.lot_status
   FROM creative_project_inventory_posts p LEFT JOIN site_item_inventory i ON i.site_item_inventory_id=p.site_item_inventory_id
   LEFT JOIN maker_project_bom_actual_links a ON a.creative_project_inventory_post_id=p.creative_project_inventory_post_id
   LEFT JOIN maker_project_bom_lines b ON b.maker_project_bom_line_id=a.maker_project_bom_line_id AND b.creative_work_project_id=p.creative_work_project_id AND b.site_item_inventory_id=p.site_item_inventory_id
   LEFT JOIN inventory_purchase_lots l ON l.inventory_purchase_lot_id=b.inventory_purchase_lot_id AND l.site_item_inventory_id=p.site_item_inventory_id
   WHERE p.creative_work_project_id=? ORDER BY p.creative_project_inventory_post_id DESC LIMIT 81`).bind(id).all(),
  db.prepare(`SELECT u.maker_finished_piece_id,u.serial_code,u.product_id,a.maker_quality_attempt_id,a.outcome,a.safety_state,
   r.creative_project_production_run_id,r.run_status,
   (SELECT q.decision FROM maker_quality_release_reviews q WHERE q.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY q.maker_quality_release_review_id DESC LIMIT 1) current_quality_decision,
   f.product_finished_inventory_lot_id,f.lot_key,f.lot_status,pr.product_production_run_id,pr.run_status product_run_status,
   oi.order_item_id,o.order_id,o.order_status
   FROM maker_finished_pieces u JOIN maker_quality_attempts a ON a.maker_quality_attempt_id=u.maker_quality_attempt_id
   LEFT JOIN creative_project_production_runs r ON r.creative_project_production_run_id=a.creative_project_production_run_id AND r.creative_work_project_id=a.creative_work_project_id
   LEFT JOIN product_finished_inventory_lots f ON f.product_finished_inventory_lot_id=u.product_finished_inventory_lot_id AND f.product_id=u.product_id
   LEFT JOIN product_production_runs pr ON pr.product_production_run_id=f.product_production_run_id AND pr.product_id=u.product_id
   LEFT JOIN maker_finished_piece_claims c ON c.maker_finished_piece_claim_id=(SELECT MAX(c2.maker_finished_piece_claim_id) FROM maker_finished_piece_claims c2 WHERE c2.maker_finished_piece_id=u.maker_finished_piece_id) AND c.action='sold'
   LEFT JOIN order_items oi ON oi.order_item_id=c.order_item_id AND oi.product_id=u.product_id
   LEFT JOIN orders o ON o.order_id=oi.order_id
   WHERE a.creative_work_project_id=? ORDER BY u.maker_finished_piece_id DESC LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT f.product_finished_inventory_lot_id,f.product_id,f.lot_key,f.lot_status,r.product_production_run_id,r.run_status,
   m.product_production_run_material_lot_id,m.inventory_purchase_lot_id,l.inventory_purchase_lot_id matched_lot_id,
   m.lot_code_snapshot,m.supplier_name_snapshot,m.quantity_consumed,m.stock_unit_label,l.lot_status purchase_lot_status,
   (SELECT COUNT(DISTINCT r2.product_id) FROM product_production_run_material_lots m2 JOIN product_production_runs r2 ON r2.product_production_run_id=m2.product_production_run_id WHERE m2.inventory_purchase_lot_id=l.inventory_purchase_lot_id AND m2.site_item_inventory_id=l.site_item_inventory_id AND r2.run_status='posted') posted_product_count
   FROM product_finished_inventory_lots f JOIN product_production_runs r ON r.product_production_run_id=f.product_production_run_id AND r.product_id=f.product_id
   JOIN product_production_run_material_lots m ON m.product_production_run_id=r.product_production_run_id
   LEFT JOIN inventory_purchase_lots l ON l.inventory_purchase_lot_id=m.inventory_purchase_lot_id AND l.site_item_inventory_id=m.site_item_inventory_id
   WHERE EXISTS(SELECT 1 FROM maker_finished_pieces u JOIN maker_quality_attempts a ON a.maker_quality_attempt_id=u.maker_quality_attempt_id WHERE a.creative_work_project_id=? AND u.product_finished_inventory_lot_id=f.product_finished_inventory_lot_id AND u.product_id=f.product_id)
   ORDER BY f.product_finished_inventory_lot_id DESC,m.product_production_run_material_lot_id DESC LIMIT 81`).bind(id).all(),
  db.prepare(`SELECT COALESCE(strftime('%Y-%m',reviewed_at),'unknown') period,COALESCE(NULLIF(TRIM(quantity_unit),''),'unknown') unit,COUNT(*) run_count,
   SUM(actual_quantity) actual,SUM(accepted_quantity) accepted,SUM(rework_quantity) rework,SUM(scrap_quantity) scrap,
   SUM(actual_quantity-accepted_quantity-rework_quantity-scrap_quantity) unclassified
   FROM creative_project_production_runs WHERE creative_work_project_id=? AND run_status='reviewed'
   GROUP BY period,unit ORDER BY period DESC,unit LIMIT 61`).bind(id).all(),
  db.prepare(`SELECT q.checkpoint_label,COUNT(*) check_count,SUM(CASE WHEN q.qa_status='pass' THEN 1 ELSE 0 END) passed,
   SUM(CASE WHEN q.qa_status='rework' THEN 1 ELSE 0 END) rework,SUM(CASE WHEN q.qa_status='fail' THEN 1 ELSE 0 END) failed,
   SUM(CASE WHEN q.qa_status='not_applicable' THEN 1 ELSE 0 END) not_applicable,
   COUNT(DISTINCT CASE WHEN q.qa_status IN ('rework','fail') THEN r.creative_project_production_run_id END) affected_runs
   FROM creative_project_production_run_qa_checks q JOIN creative_project_production_runs r ON r.creative_project_production_run_id=q.creative_project_production_run_id
   WHERE r.creative_work_project_id=? AND r.run_status='reviewed' GROUP BY q.checkpoint_label
   ORDER BY affected_runs DESC,q.checkpoint_label LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT a.maker_quality_attempt_id,a.outcome,a.safety_state,a.failure_cause,a.repair_notes,a.lessons_learned,a.created_at,
   p.maker_quality_attempt_id parent_attempt_id,p.outcome parent_outcome,r.run_status,
   (SELECT q.decision FROM maker_quality_release_reviews q WHERE q.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY q.maker_quality_release_review_id DESC LIMIT 1) latest_decision
   FROM maker_quality_attempts a LEFT JOIN maker_quality_attempts p ON p.maker_quality_attempt_id=a.parent_attempt_id AND p.creative_work_project_id=a.creative_work_project_id
   LEFT JOIN creative_project_production_runs r ON r.creative_project_production_run_id=a.creative_project_production_run_id AND r.creative_work_project_id=a.creative_work_project_id
   WHERE a.creative_work_project_id=? ORDER BY a.maker_quality_attempt_id DESC LIMIT 41`).bind(id).all(),
  db.prepare(`SELECT m.custom_request_id,c.decision,c.maker_commission_completion_review_id,c.created_at,
   p.custom_request_proof_version_id current_proof_id,p.proof_status,p.internal_production_approval_required,p.internal_production_approval_status,
   c.source_proof_version_id,
   (SELECT q.decision FROM maker_quality_release_reviews q WHERE q.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY q.maker_quality_release_review_id DESC LIMIT 1) latest_quality_decision,
   a.safety_state,t.maker_traveler_run_id,
   (SELECT COUNT(*) FROM maker_traveler_run_steps s WHERE s.maker_traveler_run_id=t.maker_traveler_run_id) total_steps,
   (SELECT COUNT(*) FROM maker_traveler_run_steps s WHERE s.maker_traveler_run_id=t.maker_traveler_run_id AND (SELECT e.event_kind FROM maker_traveler_step_events e WHERE e.maker_traveler_run_step_id=s.maker_traveler_run_step_id ORDER BY e.maker_traveler_step_event_id DESC LIMIT 1)='complete') completed_steps,
   o.order_id,o.order_status,o.payment_status,o.currency,o.shipping_country,o.fulfillment_type,
   (SELECT COUNT(*) FROM maker_order_fulfillment_evidence e WHERE e.order_id=o.order_id AND e.event_kind='packing_review') packing_reviews,
   (SELECT COUNT(*) FROM maker_order_fulfillment_evidence e WHERE e.order_id=o.order_id AND e.event_kind=CASE o.fulfillment_type WHEN 'shipping' THEN 'shipping_receipt' WHEN 'pickup' THEN 'pickup_receipt' ELSE '' END) matching_receipts,
   (SELECT COUNT(*) FROM maker_order_fulfillment_evidence e WHERE e.order_id=o.order_id AND e.event_kind IN ('damage_hold','return_hold','repair_followup')) historical_exceptions,
   (SELECT COUNT(*) FROM maker_order_fulfillment_evidence e WHERE e.order_id=o.order_id AND e.event_kind='aftercare_followup') aftercare_reviews
   FROM creative_project_manufacturing_lifecycles m
   LEFT JOIN maker_commission_completion_reviews c ON c.maker_commission_completion_review_id=(SELECT MAX(v.maker_commission_completion_review_id) FROM maker_commission_completion_reviews v WHERE v.custom_request_id=m.custom_request_id)
   LEFT JOIN custom_request_proof_versions p ON p.custom_request_proof_version_id=(SELECT v.custom_request_proof_version_id FROM custom_request_proof_versions v WHERE v.custom_request_id=m.custom_request_id ORDER BY v.version_number DESC,v.custom_request_proof_version_id DESC LIMIT 1)
   LEFT JOIN maker_finished_pieces u ON u.maker_finished_piece_id=c.source_finished_piece_id
   LEFT JOIN maker_quality_attempts a ON a.maker_quality_attempt_id=u.maker_quality_attempt_id AND a.creative_work_project_id=m.creative_work_project_id
   LEFT JOIN maker_traveler_runs t ON t.maker_traveler_run_id=c.source_traveler_run_id AND t.creative_work_project_id=m.creative_work_project_id
   LEFT JOIN custom_request_order_status_links l ON l.custom_request_order_status_link_id=c.source_order_status_link_id AND l.custom_request_id=m.custom_request_id AND COALESCE(l.link_status,'active') NOT IN ('void','expired') AND l.voided_at IS NULL AND l.expired_at IS NULL
   LEFT JOIN orders o ON o.order_id=l.order_id
   WHERE m.creative_work_project_id=? AND m.creative_project_manufacturing_lifecycle_id=(SELECT MAX(m2.creative_project_manufacturing_lifecycle_id) FROM creative_project_manufacturing_lifecycles m2 WHERE m2.custom_request_id=m.custom_request_id)
   ORDER BY m.custom_request_id LIMIT 41`).bind(id).all()
 ]);
 if(results.some(x=>x?.success===false||!Array.isArray(x?.results)))throw Error('Incomplete evidence source');
 const data=results.map(rows),limits=[40,80,80,40,80,40,80,60,40,40,40];
 return {project,observed_at:new Date().toISOString(),runs:data[0].slice(0,40),postings:data[1].slice(0,80),qa_checks:data[2].slice(0,80),handoffs:data[3].slice(0,40),traceability_build:783,material_references:data[4].slice(0,80),finished_pieces:data[5].slice(0,40),lot_allocations:data[6].slice(0,80),traceability_truncated:data.slice(4,7).some((x,i)=>x.length>limits[i+4]),quality_trends_build:785,quality_periods:data[7].slice(0,60),defect_checkpoints:data[8].slice(0,40),improvement_attempts:data[9].slice(0,40),quality_trends_truncated:data.slice(7,10).some((x,i)=>x.length>limits[i+7]),delivery_build:788,delivery_truncated:data[10].length>40,commission_delivery:data[10].slice(0,40).map(r=>{const reasons=[];if(r.decision!=='maker_handoff_ready')reasons.push('No current handoff-ready review');if(!r.current_proof_id||r.current_proof_id!==r.source_proof_version_id||r.proof_status!=='approved'||!(r.internal_production_approval_required===0||r.internal_production_approval_status==='approved'))reasons.push('Current proof approval not established');if(r.latest_quality_decision!=='approved_for_sale'||r.safety_state!=='safe')reasons.push('Current finished quality release not established');if(!r.maker_traveler_run_id||!r.total_steps||r.completed_steps!==r.total_steps)reasons.push('Traveler incomplete or unverified');if(!r.order_id)reasons.push('No current reviewed order link');else{if(!['processing','paid','completed','shipped','fulfilled'].includes(r.order_status)||r.payment_status!=='paid')reasons.push('Order or payment status requires review');if(r.currency!=='CAD'||!(r.fulfillment_type==='pickup'||r.fulfillment_type==='shipping'&&r.shipping_country==='CA'))reasons.push('Delivery policy review required');if(r.historical_exceptions>0)reasons.push('Exception history requires explicit reconciliation');if(r.fulfillment_type==='shipping'&&!r.packing_reviews)reasons.push('Packing review missing');}return {...r,review_reasons:reasons,review_state:reasons.length?'HOLD — review evidence':'Review candidate only',delivery_verified:false};}),recall_authorized:false,truncated:data.some((x,i)=>x.length>limits[i]),readiness_build:781,release_authorized:false,physical_completion_verified:false,lot_genealogy_verified:false,customer_publication_authorized:false};
}
async function readJournal(db,id){const row=await db.prepare(`SELECT setting_value,is_public FROM app_settings
  WHERE setting_key=? LIMIT 1`).bind(PREFIX+id).first();return {row,doc:decodeJournal(row)};}
const auditPath='/api/admin/workshop-production-657',repairAction='workshop_793_receipt_repair';
const uuid793=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validReceipt=(r,id)=>r.project_id===id&&uuid793.test(r.receipt_id)&&/^[a-f0-9]{64}$/.test(r.source_revision)&&/^[a-f0-9]{64}$/.test(r.payload_sha256)&&Number.isFinite(Date.parse(r.recorded_at))&&r.master_event_sent===false;
function repairMatches(a,r){const d=a.details;return a.action_type===repairAction&&Number.isSafeInteger(a.actor_user_id)&&a.actor_user_id>0&&a.actor_user_id!==r.actor_user_id&&d.original_actor_user_id===r.actor_user_id&&d.original_action==='workshop_657_review_'+r.qa_decision&&d.source_revision===r.source_revision&&d.original_payload_sha256===r.payload_sha256&&d.original_recorded_at===r.recorded_at&&d.reconstructed_from_private_receipt===true&&d.independently_verified===false&&d.product_or_stock_changed===false&&d.owner_attested===false;}
async function reconcileAudit(db,id,doc,revision){
 try{
 const result=await db.prepare(`SELECT actor_user_id,action_type,details_json FROM admin_action_audit WHERE target_type='creative_work_project' AND target_key=? AND request_method='POST' AND request_path='/api/admin/workshop-production-657' ORDER BY created_at DESC LIMIT 241`).bind(String(id)).all();
 if(result.success===false||!Array.isArray(result.results)||result.results.length>240)throw Error('Audit scope unavailable');
 const parsed=result.results.map(r=>({...r,details:JSON.parse(r.details_json)}));
 if(parsed.some(a=>!a.details||typeof a.details!=='object'||!uuid793.test(a.details.receipt_id||'')))throw Error('Invalid audit evidence');
 const receipts=doc.receipts.map(r=>{
 const matches=parsed.filter(a=>a.details?.receipt_id===r.receipt_id);
 const exact=matches.filter(a=>a.actor_user_id===r.actor_user_id&&a.action_type==='workshop_657_review_'+r.qa_decision&&a.details.source_revision===r.source_revision&&a.details.owner_attested===true&&a.details.independently_verified===false&&a.details.product_or_stock_changed===false);
 const repaired=matches.length===1&&validReceipt(r,id)&&repairMatches(matches[0],r);
 return {receipt_id:r.receipt_id,original_actor_user_id:r.actor_user_id,repair_actor_user_id:repaired?matches[0].actor_user_id:null,state:matches.length===0?'MISSING':matches.length!==1?'DUPLICATE':repaired?'REPAIRED':exact.length!==1?'MISMATCH':'MATCHED'};
 });
 return {state:doc.version!==doc.receipts.length||receipts.some(r=>!['MATCHED','REPAIRED'].includes(r.state))||parsed.length!==receipts.length?'REVIEW_REQUIRED':receipts.some(r=>r.state==='REPAIRED')?'RECONCILED_WITH_REPAIR':receipts.length?'MATCHED':'NO_RECORDS',receipts,unlinked:parsed.filter(a=>!doc.receipts.some(r=>r.receipt_id===a.details?.receipt_id)).length,current_source:doc.receipts[0]?doc.receipts[0].source_revision===revision:null};
 }catch{return {state:'UNAVAILABLE',receipts:[],unlinked:null,current_source:null};}
}
// Single conditional INSERT prevents a delayed original append duplicating a repair.
async function appendReceiptAudit(db,id,actor,action,details,journal=null){
 const sql=`INSERT INTO admin_action_audit
 (actor_user_id,action_type,target_type,target_key,request_method,request_path,details_json,created_at)
 SELECT ?,?,?,?,?,?,?,CURRENT_TIMESTAMP
 WHERE NOT EXISTS(SELECT 1 FROM admin_action_audit WHERE target_type='creative_work_project' AND target_key=?
 AND request_method='POST' AND request_path=? AND CASE WHEN json_valid(details_json) THEN
 json_extract(details_json,'$.receipt_id')=? ELSE 1 END)`+
 (journal===null?'':` AND EXISTS(SELECT 1 FROM app_settings WHERE setting_key=? AND is_public=0 AND setting_value=?)`);
 return db.prepare(sql).bind(actor,action,'creative_work_project',String(id),'POST',auditPath,JSON.stringify(details),String(id),auditPath,details.receipt_id,...(journal===null?[]:[PREFIX+id,journal])).run();
}
async function repairReceipt(access,b){
 if(Object.keys(b).sort().join(',')!=='action,confirm,expected_version,project_id,receipt_id'||b.confirm!==true||!Number.isSafeInteger(b.project_id)||!projectId(b.project_id)||!uuid793.test(b.receipt_id)||!Number.isSafeInteger(b.expected_version)||b.expected_version<1)return respond({ok:false,error:'Exact project, receipt, journal version and explicit repair confirmation required.'},400);
 const id=b.project_id,{row,doc}=await readJournal(access.db,id);
 const candidates=doc.receipts.filter(r=>r.receipt_id===b.receipt_id),r=candidates[0];
 if(!row||candidates.length!==1||doc.version!==doc.receipts.length||!validReceipt(r,id)||new Set(doc.receipts.map(x=>x.receipt_id)).size!==doc.receipts.length)return respond({ok:false,error:'Original private receipt not uniquely supported.'},409);
 if(access.admin.user_id===r.actor_user_id)return respond({ok:false,error:'A different authorized Admin must review this missing audit record.'},403);
 if(doc.version!==b.expected_version)return respond({ok:false,error:'Journal changed. Reload original receipt.'},409);
 const check=await reconcileAudit(access.db,id,doc,null),state=check.receipts.find(x=>x.receipt_id===r.receipt_id)?.state;
 if(state==='REPAIRED')return respond({ok:true,replayed:true,repair_state:state});
 if(state!=='MISSING'||check.unlinked!==0||check.receipts.some(x=>!['MISSING','MATCHED','REPAIRED'].includes(x.state)))return respond({ok:false,error:'Only an unambiguous missing audit record can be repaired; inspect other exceptions.'},409);
 const details={receipt_id:r.receipt_id,source_revision:r.source_revision,original_actor_user_id:r.actor_user_id,original_action:'workshop_657_review_'+r.qa_decision,original_payload_sha256:r.payload_sha256,original_recorded_at:r.recorded_at,reconstructed_from_private_receipt:true,owner_attested:false,independently_verified:false,product_or_stock_changed:false};
 const result=await appendReceiptAudit(access.db,id,access.admin.user_id,repairAction,details,row.setting_value);
 const after=await readJournal(access.db,id),proof=await reconcileAudit(access.db,id,after.doc,null);
 const matched=proof.receipts.find(x=>x.receipt_id===r.receipt_id);
 if(matched?.state!=='REPAIRED')return respond({ok:false,error:'Repair not verified. Reload original receipt; do not blindly retry.'},409);
 return respond({ok:true,repair_state:'REPAIRED',replayed:Number(result?.meta?.changes)!==1,repair_actor_user_id:matched.repair_actor_user_id,independently_verified:false});
}
function clientView(source,doc){return {ok:true,...source,version:doc.version,
  review_history:doc.receipts.slice(0,60),current_owner_review:currentReview(doc),
  allowed_stages:STAGES,allowed_qa:QA,allowed_purposes:PURPOSES,
  independently_verified:false,master_completion_percent:null,
  no_auto_product_or_stock_write:true};}

export async function onRequestGet(ctx){
 const access=permitted(ctx);if(access.response)return access.response;
 const params=new URL(ctx.request.url).searchParams,requested=params.get('project_id');
 const receiptKey=params.get('request_key');
 if(params.has('view')){
   const id=projectId(requested);
   if(!['planning','evidence'].includes(params.get('view'))||!id||receiptKey!==null)return respond({ok:false,error:'Choose an exact project planning view.'},400);
   if(params.get('view')==='evidence'){
     try{const evidence=await productionEvidence(access.db,id);return evidence?respond({ok:true,evidence_build:776,...evidence}):respond({ok:false,error:'Project not found or archived.'},404);}
     catch{return respond({ok:false,error:'Canonical production evidence unavailable. No cached result returned.'},503);}
   }
   try{const plan=await productionPlan(access.db,id);return plan?respond({ok:true,planning_build:774,...plan}):respond({ok:false,error:'Project not found or archived.'},404);}
   catch{return respond({ok:false,error:'Canonical planning source unavailable. No cached availability or recipe approval returned.'},503);}
 }
 if(requested===null){
   try{const projects=rows(await access.db.prepare(`SELECT creative_work_project_id,project_key,
       project_title,project_type,project_status,privacy_status,rights_status,updated_at
       FROM creative_work_projects WHERE COALESCE(project_status,'')<>'archived'
       ORDER BY datetime(updated_at) DESC,creative_work_project_id DESC LIMIT 80`).all());
     return respond({ok:true,projects,private:true,records_auto_loaded:false});}
   catch{return respond({ok:false,error:'Unable to inspect the original Creative Project list.'},503);}
 }
 const id=projectId(requested);
 if(!id)return respond({ok:false,error:'Choose a real positive Creative Project ID.'},400);
 if(receiptKey!==null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receiptKey))
   return respond({ok:false,error:'Invalid original review request key.'},400);
 try{
   if(receiptKey!==null){const {doc}=await readJournal(access.db,id);
     const receipt=doc.receipts.find(r=>r.request_key===receiptKey.toLowerCase());
     return respond({ok:true,project_id:id,found:Boolean(receipt),receipt:receipt||null,
       no_automatic_retry:true});}
   const source=await loadSource(access.db,id);
   if(!source)return respond({ok:false,error:'Creative Project not found or archived.'},404);
   const {doc}=await readJournal(access.db,id);
   return respond({...clientView(source,doc),audit_reconciliation:await reconcileAudit(access.db,id,doc,source.source_revision)});
 }catch{return respond({ok:false,error:'Original source or private workshop review unavailable. No cached approval returned.'},503);}
}

export async function onRequestPost(ctx){
 const access=permitted(ctx);if(access.response)return access.response;
 if(ctx.request.headers.get('Origin')!==new URL(ctx.request.url).origin)
   return respond({ok:false,error:'Same-origin owner submission required.'},403);
 if(!ctx.request.headers.get('Content-Type')?.toLowerCase().includes('application/json'))
   return respond({ok:false,error:'JSON content type required.'},415);
 let body;try{body=await ctx.request.json();}catch{return respond({ok:false,error:'Valid exact JSON review required.'},400);}
 if(body?.action==='repair_audit_receipt'){try{return await repairReceipt(access,body);}catch{return respond({ok:false,error:'Repair outcome unavailable; reload receipt history before any further action.'},503);}}
 let review;try{review=normalizeWorkshopReview(body);}catch(e){return respond({ok:false,error:e.message},400);}
 try{
   const source=await loadSource(access.db,review.project_id);
   if(!source)return respond({ok:false,error:'Canonical project no longer exists or is archived.'},404);
   const {row,doc}=await readJournal(access.db,review.project_id);
   const fingerprint=await hash({actor_user_id:access.admin.user_id,...review});
   const prior=doc.receipts.find(r=>r.request_key===review.request_key);
   if(prior)return prior.payload_sha256===fingerprint
     ?respond({ok:true,replayed:true,receipt:prior,version:doc.version,no_automatic_retry:true})
     :respond({ok:false,code:'IDEMPOTENCY_CONFLICT',error:'Original request key belongs to different evidence.'},409);
   if(source.source_revision!==review.expected_source_revision)
     return respond({ok:false,code:'SOURCE_DRIFT',error:'Original project, timeline or output source changed. Reload before reviewing.'},409);
   if(review.expected_version!==doc.version)
     return respond({ok:false,code:'STALE_WORKSHOP_REVIEW',error:'Another owner saved a decision. Reload the source before review.'},409);
   if(['completed','finished_private'].includes(review.stage)&&
      ['idea','planning'].includes(String(source.project.project_status).toLowerCase()))
     return respond({ok:false,code:'CANONICAL_STAGE_HOLD',
       error:'Original project is still idea/planning. Advance the canonical project through its authorized workflow before a terminal owner review.'},409);
   if(doc.receipts.length>=120)
     return respond({ok:false,code:'REVIEW_HISTORY_FULL',error:'Private review history cap reached. Require approved archive, not overwritten facts.'},409);
   let sourceEvent;try{sourceEvent=assertSourceEvent(review,source.events);}catch(e){return respond({ok:false,error:e.message},400);}
   const receipt={receipt_id:crypto.randomUUID(),request_key:review.request_key,
     project_id:review.project_id,project_key:String(source.project.project_key),
     canonical_project_status:String(source.project.project_status),
     source_revision:source.source_revision,
     source_event_id:review.source_event_id,
     source_event_type:sourceEvent?String(sourceEvent.event_type):null,
     stage:review.stage,progress_percent:review.progress_percent,purpose:review.purpose,
     qa_decision:review.qa_decision,observed_at:review.observed_at,
     review_note:review.review_note,actor_user_id:access.admin.user_id,
     recorded_at:new Date().toISOString(),payload_sha256:fingerprint,
     independently_verified:false,product_or_stock_changed:false,master_event_sent:false};
   const next={schema:657,version:doc.version+1,receipts:[receipt,...doc.receipts]};
   const packed=JSON.stringify(next);
   if(packed.length>63000)return respond({ok:false,error:'Private workshop history has reached the protected size cap.'},413);
   const write=row?await access.db.prepare(`UPDATE app_settings SET setting_value=?,is_public=0,
      updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE setting_key=?
      AND is_public=0 AND setting_value=?`)
       .bind(packed,access.admin.user_id,PREFIX+review.project_id,row.setting_value).run():
       await access.db.prepare(`INSERT INTO app_settings
      (setting_key,setting_value,is_public,updated_by_user_id,updated_at)
      VALUES(?,?,0,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO NOTHING`)
       .bind(PREFIX+review.project_id,packed,access.admin.user_id).run();
   if(Number(write?.meta?.changes)!==1)
     return respond({ok:false,code:'STALE_WORKSHOP_REVIEW',error:'Concurrent review changed private history. Inspect original request key before retry.'},409);
   const persisted=await readJournal(access.db,review.project_id).catch(()=>null);
   if(!persisted||persisted.doc.version!==next.version||persisted.doc.receipts[0]?.receipt_id!==receipt.receipt_id)
     return respond({ok:false,code:'SAVE_OUTCOME_UNKNOWN',error:'Source write outcome unknown; check original receipt key. No automatic retry.'},503);
   let audit_recorded=true;
   try{const audit=await appendReceiptAudit(access.db,review.project_id,access.admin.user_id,'workshop_657_review_'+review.qa_decision,
       {receipt_id:receipt.receipt_id,source_revision:source.source_revision,owner_attested:true,independently_verified:false,product_or_stock_changed:false});
       audit_recorded=Number(audit?.meta?.changes)===1;}
   catch{audit_recorded=false;}
   const refreshed=await loadSource(access.db,review.project_id).catch(()=>null);
   const source_current=Boolean(refreshed&&refreshed.source_revision===source.source_revision);
   return respond({ok:true,saved:true,version:next.version,receipt,audit_recorded,source_current,
     warning:!source_current?'Review saved, but the original source may have changed. Reload before further decisions.':
       !audit_recorded?'Private review saved but audit insertion failed; preserve original receipt and do not repeat.':null,
     original_project_status_updated:false,master_completion_percent:null});
 }catch{return respond({ok:false,code:'SOURCE_STORAGE_HOLD',
   error:'Source or private evidence storage unavailable. Check original receipt key; do not retry automatically.'},503);}
}
