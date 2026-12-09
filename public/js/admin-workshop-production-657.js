/* Private workshop review: explicit reads and saves only. */
(()=>{'use strict';
const API='/api/admin/workshop-production-657',$=id=>document.getElementById(id);
if(!$('dd657Form'))return;
let source=null,version=null,pendingKey=null,pendingProjectId=null,busy=false,uncertain=false;
let loadedProjects=[],planEpoch=0,sourceEpoch=0,planBusy=false;
const planningRoot=$('dd774Plan'),planningStatus=$('dd774Status'),planningButton=$('dd774Load'),search=$('dd774Search'),evidenceButton=$('dd776Load');
function resetPlan(){planEpoch++;planBusy=false;planningRoot.replaceChildren();planningButton.disabled=evidenceButton.disabled=!$('dd657Project').value;planningStatus.textContent='Select a project, then inspect its plan.';}
function filterProjects(){
 const select=$('dd657Project'),old=select.value,q=search.value.trim().toLowerCase();
 const matches=loadedProjects.filter(p=>[p.project_title,p.project_key,p.project_status,p.project_type].some(v=>String(v||'').toLowerCase().includes(q)));
 select.replaceChildren();add(select,'option','Choose a real Creative Project').value='';
 for(const p of matches)add(select,'option',p.project_title+' • '+p.project_key+' • '+p.project_status+' • '+p.project_type).value=String(p.creative_work_project_id);
 if(matches.some(p=>String(p.creative_work_project_id)===old))select.value=old;
 else if(old)select.dispatchEvent(new Event('change'));
 $('dd774Matches').textContent=matches.length+' of '+loadedProjects.length+' loaded projects (up to 80 recent source records).';
 $('dd657LoadSource').disabled=!select.value;planningButton.disabled=evidenceButton.disabled=planBusy||!select.value;
}
function renderPlan(p){
 planningRoot.replaceChildren();
 add(planningRoot,'p',p.project.project_title+' — '+p.project.project_status+' | Snapshot '+new Date(p.observed_at).toLocaleString());
 if(p.truncated)add(planningRoot,'p','Partial results; inspect original records.');
 const actions=add(planningRoot,'div','');actions.className='actions';
 for(const [href,label] of [['/admin/creative-process/?project_id=','Edit original work plan'],['/admin/project-resource-calendar/?project_id=','Book tools / set deadlines'],['/admin/project-material-planner/?project_id=','Review or reserve materials'],['/admin/workshop-knowledge/?project_id=','Inspect or approve recipe evidence']]){
  const a=add(actions,'a',label);a.href=href+encodeURIComponent(p.project.creative_work_project_id);
 }
 const group=(heading,items,describe,empty)=>{add(planningRoot,'h4',heading);const list=add(planningRoot,'ul','');for(const row of items)add(list,'li',describe(row));if(!items.length)add(list,'li',empty);};
 if(p.scheduling_build===787){
  const s=p.schedule_review;
  add(planningRoot,'h4','Dependency and delivery planning review');
  add(planningRoot,'p','Recorded deadline: '+(s.recorded_deadline||'unknown')+' · '+s.deadline_state);
  add(planningRoot,'p','Open operations: '+s.open_count+' · dependency-only planned minutes: '+(s.dependency_only_minutes??'unknown')+' · conditional earliest finish: '+(s.optimistic_finish||'unavailable'));
  for(const issue of s.issues)add(planningRoot,'p','Review: '+issue);
  group('Operation prerequisites',s.pending,r=>r.title+' · '+r.work_status+' · '+r.unmet_predecessors+' unfinished matched predecessors','No active operations.');
  add(planningRoot,'p','Conditional model assumes uninterrupted work, unlimited resources and no waiting. It does not establish remaining labour, material or equipment availability, shipping time or a promised delivery date. Review maintenance, reservations and actual work before committing.');
  add(planningRoot,'a','Review original dependencies and work status').href='/admin/project-work-orders/?project_id='+encodeURIComponent(p.project.creative_work_project_id);
 }
 group('Ordered operations',p.operations,o=>o.operation_order+'. '+(o.operation_title||o.process_name||'Untitled')+' — '+o.plan_status+' · '+(o.planned_duration_minutes==null?'Duration unknown':o.planned_duration_minutes+' planned min'),'No active plan.');
 group('Planned materials, tools and fixtures',p.resources,r=>'Operation #'+r.creative_project_operation_id+': '+(r.item_name||'Missing inventory identity')+' — '+r.resource_role+' · '+(r.planned_quantity==null?'Quantity unknown':r.planned_quantity+' '+(r.planned_unit||'unit unspecified'))+(Number(r.is_active)!==1?' · inactive or unknown':''),'No recorded requirements.');
 group('Material forecast — full planned BOM (not remaining demand)',p.material_forecast||[],r=>{
  const q=v=>v==null?'unknown':Number(v).toLocaleString(undefined,{maximumFractionDigits:4});
  const cash=r.indicative_shortfall_cost_cents==null?'unknown':(r.indicative_shortfall_cost_cents/100).toLocaleString('en-CA',{style:'currency',currency:'CAD'});
  return (r.item_name||'Missing inventory #'+r.site_item_inventory_id)+' · gross BOM '+q(r.valid_lines===r.line_count?r.gross_stock_demand:null)+' '+(r.stock_unit_label||'unit unknown')+
   ' · available incl. own reservation '+q(r.available_for_project)+' · incoming (not allocated) '+q(r.incoming_quantity)+' · gross shortfall '+q(r.gross_shortfall)+' · indicative cost '+cash+
   ' · '+(r.gross_shortfall==null?'HOLD — source/unit mismatch':r.do_not_reorder===1?'HOLD — do not reorder':r.gross_shortfall>0?'Review shortage':'No gross gap in snapshot')+
   ' · supplier '+(r.supplier_name||'unknown')+' · historical completed PO days '+q(r.observed_days)+' ('+q(r.sample_count??0)+' receipts; not a promised delivery)';
 },'No planned BOM materials; demand is unknown.');
 add(planningRoot,'p','Full BOM may include work already done. Do not order from this gross comparison. Incoming stock is not allocated, stock counts are not physically verified, and cost/lead time are not current quotes.');
 for(const [href,label] of [['/admin/inventory-replenishment/','Review low stock, landed costs & purchase orders'],['/admin/vendor-reviews/','Review supplier evidence and current quotes']])add(planningRoot,'a',label).href=href;
 if(p.equipment_build===784){
  group('Equipment readiness & preventive service — next 30 days',p.equipment,r=>{
   const value=v=>v??'unknown';
   return r.item_name+' · '+r.review_state+' · '+(r.review_reasons||[]).join('; ')+' · lifecycle '+value(r.lifecycle_status)+' / '+value(r.condition_status)+' · site condition '+value(r.site_condition)+' · last service '+value(r.last_service_at)+' · earliest service due '+value(r.earliest_service_date)+' · service interval '+value(r.service_interval_days)+' days · last inspection '+value(r.last_inspected_at)+' · calibration event '+value(r.last_calibration_event)+' · latest calibration check '+value(r.calibration_result)+' '+value(r.calibration_checked_at)+' · '+r.usage_event_count+' recorded usage events, last '+value(r.last_usage_at)+' · '+r.upcoming_blocks+' upcoming maintenance/hold entries; '+r.conflicting_bookings+' overlapping project bookings';
  },'No linked equipment found; readiness is unknown.');
  if(p.equipment_truncated)add(planningRoot,'p','HOLD — equipment rows truncated; inspect original records.');
  add(planningRoot,'p','Service dates use the earlier recorded date; missing or conflicting reviews require inspection. Usage events are not measured operating hours. No calibration validity, physical safety, or machine runtime is inferred.');
  add(planningRoot,'a','Review actual service and inspection history').href='/admin/tool-lifecycle/';
  add(planningRoot,'a','Record calibration, safety and booking reviews').href='/admin/shared-tools/';
 }
 group('Recorded bookings and deadlines — next 30 days',p.calendar,e=>new Date(e.starts_at_utc).toLocaleString()+' – '+new Date(e.ends_at_utc).toLocaleString()+' · '+e.title+' · '+(e.resource_name||'Project-wide')+(e.override_conflict?' · conflict override recorded':''),'No returned bookings; availability unknown.');
 group('Approved recipe evidence',p.recipes,r=>r.title+' · version '+r.version_number+' · '+r.relationship.replace(/_/g,' ')+' · '+r.generalization_status.replace(/_/g,' '),'No approved matching recipe.');
 add(planningRoot,'p','Planning only. Related recipes may not apply or be safe. Availability and completion are not certified.');
}
planningButton.addEventListener('click',async()=>{
 const id=$('dd657Project').value;if(!id)return;
 const epoch=++planEpoch;planBusy=planningButton.disabled=evidenceButton.disabled=true;planningRoot.replaceChildren();planningStatus.textContent='Reading plan, calendar and recipes…';
 try{const p=await call(API+'?view=planning&project_id='+encodeURIComponent(id));if(epoch!==planEpoch||$('dd657Project').value!==id)return;if(String(p.project?.creative_work_project_id)!==id)throw Error('Planning project mismatch.');renderPlan(p);planningStatus.textContent='Canonical planning snapshot loaded.';}
 catch(e){if(epoch===planEpoch)planningStatus.textContent=e.message+' No stale plan.';}
 finally{if(epoch===planEpoch)planBusy=planningButton.disabled=evidenceButton.disabled=false;}
});

evidenceButton.addEventListener('click',async()=>{
 const id=$('dd657Project').value;if(!id)return;
 const epoch=++planEpoch;planBusy=planningButton.disabled=evidenceButton.disabled=true;planningRoot.replaceChildren();planningStatus.textContent='Reading production and material evidence…';
 try{
  const p=await call(API+'?view=evidence&project_id='+encodeURIComponent(id));
  if(epoch!==planEpoch||$('dd657Project').value!==id)return;
  if(String(p.project?.creative_work_project_id)!==id)throw Error('Evidence project mismatch.');
  add(planningRoot,'h4','Actual recorded evidence — '+p.project.project_title);
  add(planningRoot,'p','Snapshot '+new Date(p.observed_at).toLocaleString()+(p.truncated?' · Partial results; inspect original records.':''));
  const group=(title,items,describe,empty)=>{add(planningRoot,'h4',title);const list=add(planningRoot,'ul','');for(const row of items)add(list,'li',describe(row));if(!items.length)add(list,'li',empty);};
  const qty=v=>v??'unknown';
  group('Production runs (including void history)',p.runs,r=>r.run_identifier+' (#'+r.creative_project_production_run_id+') · '+r.run_status+' · '+(r.quantity_unit||'unit unknown')+' · planned '+qty(r.planned_quantity)+' · actual '+qty(r.actual_quantity)+' · accepted '+qty(r.accepted_quantity)+' · rework '+qty(r.rework_quantity)+' · scrap '+qty(r.scrap_quantity)+(r.run_status==='reviewed'&&r.quantity_unit&&Number.isFinite(r.actual_quantity)&&Number.isFinite(r.planned_quantity)?' · actual minus plan '+(r.actual_quantity-r.planned_quantity):''),'No recorded runs.');
  add(planningRoot,'p',p.runs.filter(r=>r.run_status==='reviewed').length+' reviewed / '+p.runs.length+' returned runs; '+p.qa_checks.filter(q=>!['pass','not_applicable'].includes(q.qa_status)).length+' QA exceptions (returned rows only).');
  group('Run readiness review (not release approval)',p.runs.filter(r=>r.run_status==='reviewed'),r=>{
   const known=[r.actual_quantity,r.accepted_quantity,r.rework_quantity,r.scrap_quantity].every(Number.isFinite);
   const gap=known?r.actual_quantity-r.accepted_quantity-r.rework_quantity-r.scrap_quantity:null;
   const candidate=known&&Math.abs(gap)<0.000001&&r.actual_quantity>0&&r.accepted_quantity===r.actual_quantity&&r.rework_quantity===0&&r.scrap_quantity===0&&r.qa_pass_count>0&&r.qa_exception_count===0;
   return r.run_identifier+' · '+(candidate?'Review candidate':'HOLD — inspect quantities and QA')+' · unclassified '+qty(gap)+' · passed checks '+qty(r.qa_pass_count)+' · exceptions '+qty(r.qa_exception_count);
  },'No reviewed runs.');
  group('Inventory material postings',p.postings,r=>(r.item_name||'Missing inventory identity')+' · '+qty(r.stock_quantity_consumed)+' '+(r.stock_unit_label||'unit unknown')+' · '+r.posting_status+' · '+r.reviewed_run_links+' reviewed run link(s)'+(r.posting_status==='reversed'?' · excluded from actual consumption claims':''),'No material postings.');
  group('Reviewed-run QA checks',p.qa_checks,r=>'Run #'+r.creative_project_production_run_id+' · '+r.checkpoint_label+' · '+r.qa_status+' · '+r.checked_at,'No reviewed-run QA recorded.');
  group('Recorded handoff references',p.handoffs,r=>'Run #'+r.creative_project_production_run_id+' · '+r.handoff_kind+' · '+r.recorded_at,'No reviewed-run handoff recorded.');
  for(const h of p.handoffs){
   if(!h.order_id){if(['order','custom_order_draft'].includes(h.handoff_kind))add(planningRoot,'p','HOLD — no active source-linked order confirmed.');continue;}
   const eligible=h.currency==='CAD'&&(h.fulfillment_type==='pickup'||h.fulfillment_type==='shipping'&&h.shipping_country==='CA');
   add(planningRoot,'p','Order #'+h.order_id+' · '+h.order_status+' · payment '+h.payment_status+' · '+(eligible?'Canada/pickup policy candidate':'Shipping policy HOLD')+' · latest packing/fulfilment evidence: '+(h.latest_fulfillment_evidence||'none recorded'));
   add(planningRoot,'a','Review packing, pickup or shipping for order #'+h.order_id).href='/admin/order-fulfillment-care/?order_id='+encodeURIComponent(h.order_id);
  }
  add(planningRoot,'h4','Workshop reporting — returned records only');
  for(const [label,count] of [['Reviewed runs',p.runs.filter(r=>r.run_status==='reviewed').length],['QA exceptions',p.qa_checks.filter(q=>!['pass','not_applicable'].includes(q.qa_status)).length],['Material postings',p.postings.length],['Commission holds',(p.commission_delivery||[]).filter(r=>r.review_reasons.length).length]])add(planningRoot,'p',label+': '+count);
  add(planningRoot,'p',p.truncated?'Partial reporting scope.':'Returned scope only; not financial totals.');
  add(planningRoot,'p','Review candidates are not permission to release, ship, book revenue or contact customers.');
  add(planningRoot,'a','Review finished quality & release').href='/admin/finished-quality/?project_id='+encodeURIComponent(id);
  const link=add(planningRoot,'a','Open original production run evidence');link.href='/admin/custom-request/';
  add(planningRoot,'p','');add(planningRoot,'a','Open project costing & pricing').href='/admin/project-costs/?project_id='+encodeURIComponent(id);
  if(p.delivery_build===788){
   group('Commission delivery review — not shipment authorization',p.commission_delivery,r=>'Request #'+r.custom_request_id+' · '+r.review_state+' · review '+(r.decision||'none')+' · current proof '+qty(r.current_proof_id)+' / '+(r.proof_status||'unknown')+' · quality '+(r.latest_quality_decision||'unknown')+' · traveler '+r.completed_steps+'/'+r.total_steps+' · order '+qty(r.order_id)+' · packing '+r.packing_reviews+' · matching receipts '+r.matching_receipts+' · historical exceptions '+r.historical_exceptions+' · aftercare reviews '+r.aftercare_reviews+' · '+r.review_reasons.join('; '),'No current commission linked to this project.');
   if(p.delivery_truncated)add(planningRoot,'p','Partial commission review — inspect original records.');
   for(const r of p.commission_delivery){add(planningRoot,'a','Review commission #'+r.custom_request_id).href='/admin/commission-workbench/?request_id='+encodeURIComponent(r.custom_request_id);if(r.order_id)add(planningRoot,'a','Review delivery evidence for order #'+r.order_id).href='/admin/order-fulfillment-care/?order_id='+encodeURIComponent(r.order_id);}
   add(planningRoot,'p','Historical exceptions are not cleared by a later receipt or aftercare note. A receipt is evidence, not proof of final delivery. Review original records; no shipment, refund or customer contact is initiated.');
  }
  if(p.quality_trends_build===785){
   add(planningRoot,'h4','Quality trends & continuous improvement — recorded evidence');
   if(p.quality_trends_truncated)add(planningRoot,'p','Partial quality results — inspect original records before drawing conclusions.');
   group('Monthly reviewed production quantities (by recorded unit)',p.quality_periods,r=>r.period+' · '+r.unit+' · '+r.run_count+' runs · actual '+qty(r.actual)+' · accepted '+qty(r.accepted)+' · rework '+qty(r.rework)+' · scrap '+qty(r.scrap)+' · unclassified '+qty(r.unclassified)+(r.unit!=='unknown'&&r.period!=='unknown'&&Number.isFinite(r.actual)&&r.actual>0&&Number.isFinite(r.accepted)&&r.accepted>=0&&r.accepted<=r.actual?' · accepted share '+(100*r.accepted/r.actual).toFixed(1)+'%':''),'No reviewed production quantity records.');
   group('QA checkpoint exceptions (reviewed runs)',p.defect_checkpoints,r=>r.checkpoint_label+' · '+r.check_count+' recorded checks · passed '+r.passed+' · rework '+r.rework+' · failed '+r.failed+' · not applicable '+r.not_applicable+' · '+r.affected_runs+' distinct affected runs','No recorded QA checkpoints.');
   group('Human-recorded defect causes, repairs & lessons (attempt history)',p.improvement_attempts,r=>'Attempt #'+r.maker_quality_attempt_id+' · '+r.outcome+' / '+r.safety_state+' · current review '+(r.latest_decision||'not recorded')+' · '+(r.run_status||'No matched run')+' · cause '+(r.failure_cause||'not recorded')+' · '+(r.parent_attempt_id?'Repair of attempt #'+r.parent_attempt_id+' ('+r.parent_outcome+')':'No matched repair parent')+' · repair notes '+(r.repair_notes||'not recorded')+' · lessons '+(r.lessons_learned||'not recorded'),'No recorded quality attempts or lessons.');
   add(planningRoot,'p','Reviewed run summaries exclude void history. Checkpoint counts count inspections, not defective pieces. Repair attempts may describe the same piece repeatedly. No causal material/equipment ranking, automatic corrective action or quality approval.');
   add(planningRoot,'a','Record or review quality attempts').href='/admin/finished-quality/?project_id='+encodeURIComponent(id);
   add(planningRoot,'a','Review workshop process and recipe knowledge').href='/admin/workshop-knowledge/?project_id='+encodeURIComponent(id);
  }
  if(p.traceability_build===783){
   add(planningRoot,'h4','Material provenance & recall investigation — private review');
   add(planningRoot,'p','Planned BOM references are not proof of actual lot consumption. Only recorded product-run allocations support lot-level investigation. No recall or customer notification is authorized.');
   if(p.traceability_truncated)add(planningRoot,'p','HOLD — trace rows truncated; inspect originals for full scope.');
   group('Project material receipts / planned lot references',p.material_references,r=>'Post #'+r.creative_project_inventory_post_id+' · '+(r.item_name||'Unknown item')+' · '+(r.reversed?'Reversed — history only':r.posting_status||'Status unknown')+' · '+(r.lot_code?'Planned lot '+r.lot_code+' / '+(r.supplier_name||'unknown supplier'):'HOLD — no matched planned lot')+' · actual purchase-lot identity not proven','No project material receipts.');
   group('Finished piece and order references',p.finished_pieces,r=>r.serial_code+' · Product #'+r.product_id+' · QA '+(r.current_quality_decision||'HOLD')+' · '+(r.lot_key?'Finished lot '+r.lot_key+' / '+r.lot_status:'HOLD — no matched finished lot')+' · '+(r.product_run_status||'Product run unknown')+' · '+(r.order_id?'Recorded sold claim: Order #'+r.order_id+' / '+r.order_status:'No matched direct sold order line'),'No serialized finished pieces linked to project QA.');
   group('Recorded product-run purchase-lot allocations',p.lot_allocations,r=>'Product #'+r.product_id+' · finished lot '+r.lot_key+' · '+(r.matched_lot_id?'Purchase lot #'+r.matched_lot_id+' / '+(r.lot_code_snapshot||'code unknown'):'HOLD — purchase lot not matched')+' · '+(r.supplier_name_snapshot||'Supplier unknown')+' · '+qty(r.quantity_consumed)+' '+r.stock_unit_label+' · '+(r.run_status==='posted'&&r.lot_status!=='reversed'&&r.matched_lot_id?'Recorded allocation; review affected scope':'HOLD / historical allocation')+' · '+qty(r.posted_product_count)+' distinct products with posted allocations for matched lot','No actual product-run lot allocations returned.');
   for(const product of new Set(p.finished_pieces.map(r=>r.product_id)))add(planningRoot,'a','Inspect original product lineage #'+product).href='/admin/product-lineage/?product_id='+encodeURIComponent(product);
   add(planningRoot,'p','Direct sold claims only; kit orders, legacy stock and unlinked sales need separate investigation. A zero count is not recall clearance.');
  }
  add(planningRoot,'p','Recorded facts only. No physical completion, lot genealogy, finance or publication certification.');
  planningStatus.textContent='Production evidence loaded.';
 }catch(e){if(epoch===planEpoch){planningRoot.replaceChildren();planningStatus.textContent=e.message+' Evidence cleared.';}}
 finally{if(epoch===planEpoch)planBusy=planningButton.disabled=evidenceButton.disabled=false;}
});
search.addEventListener('input',filterProjects);

const status=(t,k='')=>{const el=$('dd657Status');el.textContent=t;el.className=k;};
const add=(parent,tag,s)=>{const el=document.createElement(tag);el.textContent=s;parent.appendChild(el);return el;};
const clearPending=()=>{pendingKey=null;pendingProjectId=null;uncertain=false;$('dd657Check').disabled=true;};
const clearSource=()=>{sourceEpoch++;source=null;version=null;$('dd657Save').disabled=true;$('dd657Confirm').checked=$('dd657Personal').checked=false;if($('dd670Reviewed'))$('dd670Reviewed').textContent='HOLD';
  $('dd657Event').replaceChildren();add($('dd657Event'),'option','No verified source loaded').value='0';
  $('dd657Outputs').replaceChildren();$('dd657History').replaceChildren();
  $('dd657Source').textContent='Project source not verified.';
  $('dd657Latest').textContent='No current review; QA remains HOLD.';};
async function call(url,options){const response=await fetch(url,{credentials:'same-origin',cache:'no-store',...options});
  const data=await response.json().catch(()=>({ok:false,error:'Private source response unreadable.'}));
  if(!response.ok||data.ok!==true)throw new Error(data.error||'Source evidence request failed.');return data;}
function showSource(data){clearSource();source=data;version=data.version;
  const p=data.project||{},ev=data.events||[],out=data.outputs||[],history=data.review_history||[];
  $('dd657Source').textContent='Original '+p.project_key+' — '+p.project_title+
    ' | canonical status: '+p.project_status+' | purpose/type: '+p.project_type+
    ' | source privacy: '+p.privacy_status+' | '+(data.total_events??0)+
    ' real active timeline events'+(data.event_list_truncated?' (latest 40 selectable)':'')+
    '. Owner progress does not change status.';
  const event=$('dd657Event');add(event,'option','None — only 0% / not reviewed').value='0';
  for(const e of ev){const opt=add(event,'option','#'+e.creative_work_event_id+' • '+e.event_type+
    ' • '+e.event_title+' • '+e.occurred_at);opt.value=String(e.creative_work_event_id);}
  for(const o of out)add($('dd657Outputs'),'li',(o.output_label||o.output_key)+
    ': '+o.output_status+' / approval '+o.approval_status+' (canonical; not changed here).');
  const latest=data.current_owner_review;
  const reviewed=$('dd670Reviewed');if(reviewed)reviewed.textContent=latest?String(latest.progress_percent)+'%':'HOLD';
  $('dd657Latest').textContent=latest?'Latest local owner review: '+latest.stage+
    ', '+latest.progress_percent+'% estimated, QA '+latest.qa_decision+' (actor #'+latest.actor_user_id+
    ', '+latest.recorded_at+'). This does not independently certify readiness.':
    'No saved review; certification and progress remain UNKNOWN / HOLD.';
  for(const h of history)add($('dd657History'),'li',h.recorded_at+' • #'+h.receipt_id+
    ' • '+h.stage+' • '+h.progress_percent+'% estimated • QA '+h.qa_decision+
    ' • event '+h.source_event_id+' • '+h.review_note);
  const audit=data.audit_reconciliation;
  if(audit){add($('dd657History'),'li','Audit reconciliation: '+audit.state+' · unlinked audit rows '+(audit.unlinked??'unknown')+' · latest source '+(audit.current_source===true?'current':audit.current_source===false?'changed':'unknown')+' (local readback only)');for(const r of audit.receipts){const li=add($('dd657History'),'li',r.receipt_id+' · '+r.state+(r.repair_actor_user_id?' · reconstructed by Admin #'+r.repair_actor_user_id:''));if(r.state==='MISSING'){const button=add(li,'button','Review missing audit / reconstruct');button.type='button';button.addEventListener('click',async()=>{
    if(busy||pendingKey||source!==data||!window.confirm('Reconstruct the missing audit entry from this exact private receipt? A different Admin must confirm. This does not certify QA or change the original receipt.'))return;
    busy=true;button.disabled=true;$('dd657Save').disabled=true;
    try{const result=await call(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'repair_audit_receipt',project_id:Number(p.creative_work_project_id),receipt_id:r.receipt_id,expected_version:data.version,confirm:true})});status('Audit '+result.repair_state+'; reload source. Original receipt unchanged.','success');}
    catch(e){status(e.message+' Reload the receipt before further action.','error');}
    finally{clearSource();busy=false;}
   });}}}
  $('dd657Save').disabled=false;
}
$('dd657LoadProjects').addEventListener('click',async()=>{
  if(busy)return;busy=true;$('dd657LoadProjects').disabled=true;clearSource();resetPlan();loadedProjects=[];search.value='';$('dd657Project').disabled=search.disabled=$('dd657LoadSource').disabled=planningButton.disabled=evidenceButton.disabled=true;status('Reading source projects…');
  try{const d=await call(API);
    const total=$('dd670Total'),active=$('dd670Active');if(total)total.textContent=String((d.projects||[]).length);
    if(active)active.textContent=String((d.projects||[]).filter(p=>/active|progress|making|open|started/i.test(String(p.project_status||''))).length);
    loadedProjects=d.projects||[];filterProjects();resetPlan();
    status(pendingKey?'Project list loaded; check uncertain receipt.':
      'Select a project and inspect its source.',pendingKey?'hold':'success');}
  catch(e){$('dd657Project').replaceChildren();$('dd657LoadSource').disabled=true;resetPlan();$('dd774Matches').textContent='Project list unavailable.';
    status(e.message+' Source identity remains HOLD.','error');}
  finally{busy=false;$('dd657LoadProjects').disabled=$('dd657Project').disabled=search.disabled=false;}
});
$('dd657Project').addEventListener('change',()=>{$('dd657Form').reset();clearSource();resetPlan();status('Project changed. Start a new review.');
  $('dd657LoadSource').disabled=!$('dd657Project').value;
  if(pendingKey){uncertain=true;status('Check uncertain receipt before submitting.','hold');}
});
$('dd657LoadSource').addEventListener('click',async()=>{
  if(busy||!$('dd657Project').value)return;if(pendingKey){status('Check the uncertain receipt before another review.','hold');return;}const id=$('dd657Project').value;busy=true;$('dd657LoadSource').disabled=true;clearSource();const epoch=sourceEpoch;
  status('Inspecting project and review history…');
  try{const data=await call(API+'?project_id='+encodeURIComponent(id));
    if(sourceEpoch!==epoch||$('dd657Project').value!==id)return;
    showSource(data);status('Source loaded; progress and QA are owner attestations.','success');}
  catch(e){if(sourceEpoch===epoch){clearSource();status(e.message+' No stale review can be saved.','error');}}
  finally{busy=false;$('dd657LoadSource').disabled=!$('dd657Project').value;}
});
$('dd657Form').addEventListener('input',()=>{if(!busy&&pendingKey){uncertain=true;
  $('dd657Save').disabled=true;status('Prior save may have committed. Check its receipt and reload.','hold');}});
$('dd657Form').addEventListener('submit',async event=>{
  event.preventDefault();if(busy||uncertain||!source||version===null||!$('dd657Confirm').checked||!$('dd657Personal').checked)return;
  const when=new Date($('dd657Observed').value);if(Number.isNaN(when.getTime())){status('Enter a real observation time.','error');return;}
  const request={action:'record_review',project_id:Number(source.project.creative_work_project_id),
    expected_source_revision:source.source_revision,stage:$('dd657Stage').value,
    progress_percent:Number($('dd657Progress').value),purpose:$('dd657Purpose').value,
    qa_decision:$('dd657Qa').value,source_event_id:Number($('dd657Event').value),
    observed_at:when.toISOString(),review_note:$('dd657Note').value.trim(),
    personally_observed:$('dd657Personal').checked,owner_confirmation:$('dd657Confirm').checked,
    expected_version:version,request_key:pendingKey||crypto.randomUUID()};
  pendingKey=request.request_key;pendingProjectId=request.project_id;busy=true;$('dd657Save').disabled=true;$('dd657Check').disabled=false;
  const lock=v=>{$('dd657Project').disabled=search.disabled=v;for(const f of $('dd657Form').querySelectorAll('fieldset'))f.disabled=v;};lock(true);
  status('Recording this exact private owner review once…');
  try{const data=await call(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
    status(data.warning||'Private review saved. No project, inventory, product, publication or completion change.','success');
    $('dd657Note').value='';$('dd657Confirm').checked=false;$('dd657Personal').checked=false;
    clearSource();clearPending();}
  catch(e){uncertain=true;status(e.message+' Inspect the original request key before any new attempt.','error');}
  finally{lock(false);busy=false;$('dd657Save').disabled=uncertain||version===null;}
});
$('dd657Check').addEventListener('click',async()=>{
  if(!pendingKey||!pendingProjectId||busy)return;busy=true;$('dd657Check').disabled=true;
  try{const d=await call(API+'?project_id='+encodeURIComponent(pendingProjectId)+
    '&request_key='+encodeURIComponent(pendingKey));
    status(d.found?'Original receipt '+d.receipt.receipt_id+' exists. Reload project before another review.':
      'No receipt found. Review source before resubmitting.','hold');
    if(d.found===true||d.found===false){clearSource();clearPending();}}
  catch(e){status(e.message+' Original outcome unknown.','error');}
  finally{busy=false;$('dd657Check').disabled=!pendingKey;}
});
})();
