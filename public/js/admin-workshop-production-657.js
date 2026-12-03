/* Build 657: manual Creative Process inspection and private workshop decision.
 * No automatic data reads, source writes, stock/provider calls, or retries. */
(()=>{'use strict';
const API='/api/admin/workshop-production-657',$=id=>document.getElementById(id);
if(!$('dd657Form'))return;
let source=null,version=null,pendingKey=null,pendingProjectId=null,busy=false,uncertain=false;
let loadedProjects=[],planEpoch=0;
const planningRoot=$('dd774Plan'),planningStatus=$('dd774Status'),planningButton=$('dd774Load'),search=$('dd774Search'),evidenceButton=$('dd776Load');
function resetPlan(){planEpoch++;planningRoot.replaceChildren();planningButton.disabled=evidenceButton.disabled=!$('dd657Project').value;planningStatus.textContent='Select an original project, then request its plan.';}
function filterProjects(){
 const select=$('dd657Project'),old=select.value,q=search.value.trim().toLowerCase();
 const matches=loadedProjects.filter(p=>[p.project_title,p.project_key,p.project_status,p.project_type].some(v=>String(v||'').toLowerCase().includes(q)));
 select.replaceChildren();add(select,'option','Choose a real Creative Project').value='';
 for(const p of matches)add(select,'option',p.project_title+' • '+p.project_status+' • '+p.project_type).value=String(p.creative_work_project_id);
 if(matches.some(p=>String(p.creative_work_project_id)===old))select.value=old;
 else if(old)select.dispatchEvent(new Event('change'));
 $('dd774Matches').textContent=matches.length+' of '+loadedProjects.length+' loaded projects (up to 80 recent source records).';
 $('dd657LoadSource').disabled=!select.value;planningButton.disabled=evidenceButton.disabled=!select.value;
}
function renderPlan(p){
 planningRoot.replaceChildren();
 add(planningRoot,'p',p.project.project_title+' — '+p.project.project_status+' | Snapshot '+new Date(p.observed_at).toLocaleString());
 if(p.truncated)add(planningRoot,'p','Bounded results: some rows omitted. Open the original workspace for the full record.');
 const actions=add(planningRoot,'div','');actions.className='actions';
 for(const [href,label] of [['/admin/creative-process/?project_id=','Edit original work plan'],['/admin/project-resource-calendar/?project_id=','Book tools / set deadlines'],['/admin/project-material-planner/?project_id=','Review or reserve materials'],['/admin/workshop-knowledge/?project_id=','Inspect or approve recipe evidence']]){
  const a=add(actions,'a',label);a.href=href+encodeURIComponent(p.project.creative_work_project_id);
 }
 const group=(heading,items,describe,empty)=>{add(planningRoot,'h4',heading);const list=add(planningRoot,'ul','');for(const row of items)add(list,'li',describe(row));if(!items.length)add(list,'li',empty);};
 group('Ordered operations',p.operations,o=>o.operation_order+'. '+(o.operation_title||o.process_name||'Untitled')+' — '+o.plan_status+' · '+(o.planned_duration_minutes==null?'Duration unknown':o.planned_duration_minutes+' planned min'),'No active operation plan recorded.');
 group('Planned materials, tools and fixtures',p.resources,r=>'Operation #'+r.creative_project_operation_id+': '+(r.item_name||'Missing inventory identity')+' — '+r.resource_role+' · '+(r.planned_quantity==null?'Quantity unknown':r.planned_quantity+' '+(r.planned_unit||'unit unspecified'))+(Number(r.is_active)!==1?' · inactive or unknown':''),'No resource requirements recorded.');
 group('Recorded bookings and deadlines — next 30 days',p.calendar,e=>new Date(e.starts_at_utc).toLocaleString()+' – '+new Date(e.ends_at_utc).toLocaleString()+' · '+e.title+' · '+(e.resource_name||'Project-wide')+(e.override_conflict?' · conflict override recorded':''),'No active entries in the returned window; availability is not proven.');
 group('Approved recipe evidence',p.recipes,r=>r.title+' · version '+r.version_number+' · '+r.relationship.replace(/_/g,' ')+' · '+r.generalization_status.replace(/_/g,' '),'No approved matching recipe recorded.');
 add(planningRoot,'p','Planning evidence only. Related recipes are not automatically applicable or safe; physical availability and production completion are not certified.');
}
planningButton.addEventListener('click',async()=>{
 const id=$('dd657Project').value;if(!id)return;
 const epoch=++planEpoch;planningButton.disabled=evidenceButton.disabled=true;planningRoot.replaceChildren();planningStatus.textContent='Reading original operation, calendar and recipe sources…';
 try{const p=await call(API+'?view=planning&project_id='+encodeURIComponent(id));if(epoch!==planEpoch||$('dd657Project').value!==id)return;renderPlan(p);planningStatus.textContent='Canonical planning snapshot loaded.';}
 catch(e){if(epoch===planEpoch)planningStatus.textContent=e.message+' No stale plan retained.';}
 finally{if(epoch===planEpoch)planningButton.disabled=evidenceButton.disabled=false;}
});

evidenceButton.addEventListener('click',async()=>{
 const id=$('dd657Project').value;if(!id)return;
 const epoch=++planEpoch;planningButton.disabled=evidenceButton.disabled=true;planningRoot.replaceChildren();planningStatus.textContent='Reading recorded production and material evidence…';
 try{
  const p=await call(API+'?view=evidence&project_id='+encodeURIComponent(id));
  if(epoch!==planEpoch||$('dd657Project').value!==id)return;
  add(planningRoot,'h4','Actual recorded evidence — '+p.project.project_title);
  add(planningRoot,'p','Snapshot '+new Date(p.observed_at).toLocaleString()+(p.truncated?' · Bounded results; inspect the original records for omitted rows.':''));
  const group=(title,items,describe,empty)=>{add(planningRoot,'h4',title);const list=add(planningRoot,'ul','');for(const row of items)add(list,'li',describe(row));if(!items.length)add(list,'li',empty);};
  group('Production runs (including void history)',p.runs,r=>r.run_identifier+' (#'+r.creative_project_production_run_id+') · '+r.run_status+' · actual '+r.actual_quantity+' '+r.quantity_unit+' · accepted '+r.accepted_quantity+' · rework '+r.rework_quantity+' · scrap '+r.scrap_quantity,'No recorded production runs.');
  group('Inventory material postings',p.postings,r=>(r.item_name||'Missing inventory identity')+' · '+r.stock_quantity_consumed+' '+(r.stock_unit_label||'unit unknown')+' · '+r.posting_status+' · '+r.reviewed_run_links+' reviewed run link(s)'+(r.posting_status==='reversed'?' · excluded from actual consumption claims':''),'No recorded material postings.');
  group('Reviewed-run QA checks',p.qa_checks,r=>'Run #'+r.creative_project_production_run_id+' · '+r.checkpoint_label+' · '+r.qa_status+' · '+r.checked_at,'No QA checks recorded for reviewed runs.');
  group('Recorded handoff references',p.handoffs,r=>'Run #'+r.creative_project_production_run_id+' · '+r.handoff_kind+' · '+r.recorded_at,'No reviewed-run handoff reference recorded.');
  const link=add(planningRoot,'a','Open original production run evidence');link.href='/admin/production-run-evidence/';
  add(planningRoot,'p','Recorded facts only. No physical completion, purchase-lot genealogy, financial reconciliation or customer publication is certified here.');
  planningStatus.textContent='Original production evidence loaded.';
 }catch(e){if(epoch===planEpoch){planningRoot.replaceChildren();planningStatus.textContent=e.message+' No stale evidence retained.';}}
 finally{if(epoch===planEpoch)planningButton.disabled=evidenceButton.disabled=false;}
});
search.addEventListener('input',filterProjects);

const status=(t,k='')=>{const el=$('dd657Status');el.textContent=t;el.className=k;};
const add=(parent,tag,s)=>{const el=document.createElement(tag);el.textContent=s;parent.appendChild(el);return el;};
const clearPending=()=>{pendingKey=null;pendingProjectId=null;uncertain=false;$('dd657Check').disabled=true;};
const clearSource=()=>{source=null;version=null;$('dd657Save').disabled=true;
  $('dd657Event').replaceChildren();add($('dd657Event'),'option','No verified source loaded').value='0';
  $('dd657Outputs').replaceChildren();$('dd657History').replaceChildren();
  $('dd657Source').textContent='Original project source is not currently verified.';
  $('dd657Latest').textContent='No current owner review confirmed; all QA approval remains HOLD.';};
async function call(url,options){const response=await fetch(url,{credentials:'same-origin',cache:'no-store',...options});
  const data=await response.json().catch(()=>({ok:false,error:'Private source response unreadable.'}));
  if(!response.ok||data.ok!==true)throw new Error(data.error||'Source evidence request failed.');return data;}
function showSource(data){clearSource();source=data;version=data.version;
  const p=data.project||{},ev=data.events||[],out=data.outputs||[],history=data.review_history||[];
  $('dd657Source').textContent='Original '+p.project_key+' — '+p.project_title+
    ' | canonical status: '+p.project_status+' | purpose/type: '+p.project_type+
    ' | source privacy: '+p.privacy_status+' | '+(data.total_events??0)+
    ' real active timeline events'+(data.event_list_truncated?' (only latest 40 selectable)':'')+
    '. Owner progress is separate and does not update this status.';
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
    'No saved local workshop review; certification and progress remain UNKNOWN / HOLD.';
  for(const h of history)add($('dd657History'),'li',h.recorded_at+' • #'+h.receipt_id+
    ' • '+h.stage+' • '+h.progress_percent+'% estimated • QA '+h.qa_decision+
    ' • event '+h.source_event_id+' • '+h.review_note);
  $('dd657Save').disabled=false;
}
$('dd657LoadProjects').addEventListener('click',async()=>{
  if(busy)return;busy=true;$('dd657LoadProjects').disabled=true;clearSource();resetPlan();loadedProjects=[];search.value='';status('Reading live source project identities…');
  try{const d=await call(API),select=$('dd657Project'),selected=select.value;select.replaceChildren();
    add(select,'option','Choose a real Creative Project').value='';
    const total=$('dd670Total'),active=$('dd670Active');if(total)total.textContent=String((d.projects||[]).length);
    if(active)active.textContent=String((d.projects||[]).filter(p=>/active|progress|making|open|started/i.test(String(p.project_status||''))).length);
    for(const p of d.projects||[]){const o=add(select,'option',p.project_title+' • '+p.project_key+
      ' • '+p.project_status+' • '+p.project_type);o.value=String(p.creative_work_project_id);}
    if((d.projects||[]).some(x=>String(x.creative_work_project_id)===selected))select.value=selected;
    loadedProjects=d.projects||[];filterProjects();resetPlan();
    status(pendingKey?'Project list loaded, but the original uncertain receipt still needs a deliberate check.':
      'Original source project list loaded. Select one and inspect its current details.',pendingKey?'hold':'success');}
  catch(e){$('dd657Project').replaceChildren();$('dd657LoadSource').disabled=true;resetPlan();$('dd774Matches').textContent='Project list unavailable.';
    status(e.message+' Source identity remains HOLD.','error');}
  finally{busy=false;$('dd657LoadProjects').disabled=false;}
});
$('dd657Project').addEventListener('change',()=>{clearSource();resetPlan();
  $('dd657LoadSource').disabled=!$('dd657Project').value;
  if(pendingKey){uncertain=true;status('Original request state uncertain. Check it before changing project or submitting.','hold');}
});
$('dd657LoadSource').addEventListener('click',async()=>{
  if(busy||!$('dd657Project').value)return;if(pendingKey){status('Check the original uncertain receipt before loading another review.','hold');return;}const id=$('dd657Project').value;busy=true;$('dd657LoadSource').disabled=true;clearSource();
  status('Inspecting original project, recent events, outputs and private review history…');
  try{const data=await call(API+'?project_id='+encodeURIComponent(id));
    if($('dd657Project').value!==id)return;
    showSource(data);status('Genuine source loaded. All progress and QA decisions remain private owner attestations.','success');}
  catch(e){clearSource();status(e.message+' No stale review can be saved.','error');}
  finally{busy=false;$('dd657LoadSource').disabled=!$('dd657Project').value;}
});
$('dd657Form').addEventListener('input',()=>{if(!busy&&pendingKey){uncertain=true;
  $('dd657Save').disabled=true;status('A prior save may have committed. Check the original receipt and reload before editing.','hold');}});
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
  status('Recording this exact private owner review once…');
  try{const data=await call(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
    status(data.warning||'Private workshop review saved. Source project status, inventory, Products, publication and completion certification were unchanged.','success');
    $('dd657Note').value='';$('dd657Confirm').checked=false;$('dd657Personal').checked=false;
    clearSource();clearPending();}
  catch(e){uncertain=true;status(e.message+' Inspect the original request key before any new attempt.','error');}
  finally{busy=false;$('dd657Save').disabled=uncertain||version===null;}
});
$('dd657Check').addEventListener('click',async()=>{
  if(!pendingKey||!pendingProjectId||busy)return;busy=true;$('dd657Check').disabled=true;
  try{const d=await call(API+'?project_id='+encodeURIComponent(pendingProjectId)+
    '&request_key='+encodeURIComponent(pendingKey));
    status(d.found?'Original receipt '+d.receipt.receipt_id+' exists. Explicitly reload the live project before any further review.':
      'No stored receipt was found in this project. Review current source before deciding whether to submit again.','hold');
    if(d.found===true||d.found===false){clearSource();clearPending();}}
  catch(e){status(e.message+' Original request outcome remains unknown.','error');}
  finally{busy=false;$('dd657Check').disabled=!pendingKey;}
});
})();
