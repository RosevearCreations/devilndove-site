// Release 467 Build 378 — safe cross-project workstation demand display.
document.addEventListener('DOMContentLoaded',()=>{
 const el=id=>document.getElementById(id),root=el('capacityMount');
 if(!root)return;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const search=el('capacitySearch'),filter=el('capacityFilter'),next=el('capacityNext'),previous=el('capacityPrevious');
 let data=null,cursors=[0],cursor=0,epoch=0,abort=null;
 const status=el('capacityStatus');
 const announce=message=>{if(status)status.textContent=message;};
 function clearPrivate(message){++epoch;abort?.abort();data=null;cursors=[0];cursor=0;root.replaceChildren();root.setAttribute('aria-busy','false');next.disabled=previous.disabled=true;announce(message);}
 document.addEventListener('dd:auth-changed',e=>{if(e.detail?.logged_in===false||e.detail?.user?.role&&String(e.detail.user.role).toLowerCase()!=='admin')clearPrivate('Administrator session unavailable. Sign in and refresh.');});
 window.addEventListener('pagehide',()=>clearPrivate('Private workshop view cleared.'));
 window.addEventListener('pageshow',e=>{if(e.persisted)load(true);});
 const link=id=>'/admin/creative-process/?project_id='+encodeURIComponent(id);
 function paint(){
  if(!data)return;
  const q=String(search?.value||'').trim().toLowerCase(),kind=filter?.value||'all';
  const projectName=id=>data.projects.find(p=>p.id===id)?.title||('Project '+id);
  const visible=data.workstations.filter(s=>{
   if(kind==='shared'&&!s.shared_demand)return false;
   if(kind==='used'&&!s.demand_project_ids.length)return false;
   return !q||(s.name+' '+s.process_name+' '+s.demand_project_ids.map(projectName).join(' ')).toLowerCase().includes(q);
  });
  root.innerHTML='<p><strong>'+Number(data.summary?.loaded_projects||0)+'</strong> loaded projects; <strong>'+Number(data.summary?.station_tools||0)+'</strong> active station tools; <strong>'+Number(data.summary?.shared_demand_stations||0)+'</strong> stations referenced by multiple projects.</p>'+
   '<p class="small">Availability: <strong>Not verified</strong>. No time-based bookings, machine occupancy, or free slots can be inferred from these sources. Filters search this loaded page only.</p>'+
   (Object.values(data.completeness||{}).some(Boolean)?'<p class="admin-error">Some source rows exceed this page\'s read limits. Results are incomplete; do not conclude a station is unused.</p>':'')+
   '<div class="admin-table-wrap"><table><thead><tr><th>Workstation tool</th><th>Referenced projects</th><th>Capacity signal</th><th>Inventory</th></tr></thead><tbody>'+
   (visible.map(s=>'<tr><td><strong>'+esc(s.name)+'</strong><div class="small">'+esc(s.process_name)+'</div></td><td>'+
    (s.demand_project_ids.map(id=>'<div><a href="'+esc(link(id))+'">'+esc(projectName(id))+'</a></div>').join('')||'No references on this page')+
    '</td><td>'+ (s.shared_demand?'<strong>Shared demand—coordinate use</strong>':(s.demand_project_ids.length?'Referenced':'No recorded reference on page'))+
    '<div class="small">Actual time availability unverified</div></td><td><a href="/admin/inventory-operations/">Review station</a></td></tr>').join('')||
    '<tr><td colspan="4">No matching workstation records on this page.</td></tr>')+'</tbody></table></div>'+
    '<h2>Project equipment requirements</h2><div class="admin-table-wrap"><table><thead><tr><th>Project</th><th>Station references</th><th>Equipment needing assignment</th><th>Open</th></tr></thead><tbody>'+
    (data.projects.map(p=>'<tr><td>'+esc(p.title)+'</td><td>'+p.workstation_ids.length+'</td><td>'+
      (p.unmapped_equipment.map(x=>esc(x.name)).join(', ')||'None in loaded requirements')+
      '</td><td><a href="'+esc(link(p.id))+'">Creative Process</a></td></tr>').join('')||
     '<tr><td colspan="4">No active projects on this page.</td></tr>')+'</tbody></table></div>';
  if(data.management?.build===809){
   const m=data.management,visible=m.projects.filter(p=>!q||(p.title+' '+p.signals.map(x=>x.domain+' '+x.code).join(' ')).toLowerCase().includes(q));
   root.innerHTML+='<h2>Management review &amp; operational exceptions</h2><p>'+esc(m.projects_with_signals)+' projects with review signals in this loaded page. '+(m.partial?'Partial portfolio; not company-wide. ':'')+'Historical failures are not automatically unresolved defects. No independent financial, quality or delivery closure is implied.</p><div class="admin-table-wrap"><table><thead><tr><th>Project</th><th>Current review signals</th><th>Historical quality failures / ledger state</th><th>Original workspaces</th></tr></thead><tbody>'+ (visible.map(p=>'<tr><td>'+esc(p.title)+'</td><td>'+(p.signals.map(x=>'<div><strong>'+esc(x.domain)+'</strong> · '+esc(x.code.replaceAll('_',' '))+' — '+esc(x.detail??'Unknown')+'</div>').join('')||'No signals in this bounded read; not certified closed')+'</td><td>'+esc(p.historical_quality_failures??'Unknown')+' / '+esc(p.ledger_state)+'</td><td><a href="/admin/project-costs/?project_id='+encodeURIComponent(p.project_id)+'">Costs &amp; inventory ledger</a> · <a href="/admin/project-work-orders/?project_id='+encodeURIComponent(p.project_id)+'">Work orders</a> · <a href="/admin/commission-workbench/">Commission review</a> · <a href="/admin/finished-quality/">Quality</a></td></tr>').join('')||'<tr><td colspan="4">No matching projects in this page.</td></tr>')+'</tbody></table></div>';
  }
  if(data.portfolio?.build===796){
   const p=data.portfolio,stat=x=>x.value==null?'Unknown':esc(x.value)+' ('+esc(x.missing_projects)+' projects without values)';
   root.innerHTML+='<h2>Workshop portfolio reporting</h2><p>Loaded '+esc(p.loaded_projects)+' of '+esc(p.total_non_archived_projects)+' non-archived projects. '+(p.full_project_scope?'All projects in this read.':'Partial page — not business-wide totals.')+' Filters do not change these page totals.</p>'+
    '<p>'+p.status_counts.map(x=>esc(x.status)+': '+esc(x.count)).join(' · ')+'</p><p>Projects with recorded blockers: '+esc(p.blocked_projects)+'; unknown operation records: '+esc(p.unknown_operation_projects)+'; incomplete open estimates: '+esc(p.projects_with_incomplete_open_estimates)+'.</p><p>Recorded labour minutes: '+stat(p.recorded_labour_minutes)+'; known open planned minutes: '+stat(p.known_open_plan_minutes)+'. Not machine hours or remaining time.</p>'+
    '<div class="admin-table-wrap"><table><thead><tr><th>Reviewed run unit</th><th>Runs</th><th>Known actual</th><th>Known accepted</th><th>Missing actual / accepted</th></tr></thead><tbody>'+
    (p.reviewed_run_quantities.map(x=>'<tr><td>'+esc(x.unit||'Unknown unit')+'</td><td>'+esc(x.run_count)+'</td><td>'+esc(x.known_actual??'Unknown')+'</td><td>'+esc(x.known_accepted??'Unknown')+'</td><td>'+esc(x.missing_actual)+' / '+esc(x.missing_accepted)+'</td></tr>').join('')||'<tr><td colspan="5">No reviewed production runs in this page.</td></tr>')+'</tbody></table></div>'+
    '<p>Quantities are grouped by recorded unit; never combine unlike units. '+(p.unit_groups_truncated?'Unit groups truncated. ':'')+'Not financial totals, verified physical completion or a delivery promise. <a href="/admin/project-costs/">Review original project costs</a> · <a href="/admin/workshop-readiness/">Workshop readiness</a></p>';
  }
  if(data.workload_build===786){
   const val=v=>v==null?'Unknown':esc(v),names=new Map(data.projects.map(p=>[p.id,p.title]));
   const list=(data.workload||[]).filter(r=>!q||String(names.get(r.creative_work_project_id)||'').toLowerCase().includes(q)).slice().sort((a,b)=>(a.recorded_deadline||'9999').localeCompare(b.recorded_deadline||'9999'));
   root.innerHTML+='<h2>Workload & priority review — loaded projects only</h2><p>Recorded deadline order, not an automatic priority change. Planned open minutes are full estimates, not remaining time; recorded minutes are not measured machine hours. Calendar counts cover the next 30 days, not available slots.</p><div class="admin-table-wrap"><table><thead><tr><th>Project / review</th><th>Deadline</th><th>Open / blocked</th><th>Known open planned minutes</th><th>Recorded labour minutes (all / open)</th><th>Bookings / maintenance conflicts</th></tr></thead><tbody>'+list.map(r=>'<tr><td><a href="/admin/project-work-orders/?project_id='+encodeURIComponent(r.creative_work_project_id)+'">'+esc(names.get(r.creative_work_project_id))+'</a><div>'+esc(r.priority)+'</div></td><td>'+val(r.recorded_deadline)+'</td><td>'+val(r.open_operations)+' / '+val(r.blocked_operations)+'</td><td>'+val(r.known_open_planned_minutes)+(r.open_estimates_complete?'':' (incomplete estimates)')+'</td><td>'+val(r.recorded_minutes)+' / '+val(r.open_recorded_minutes)+'</td><td>'+val(r.upcoming_bookings)+' / '+val(r.maintenance_conflicts)+'</td></tr>').join('')+'</tbody></table></div><p><a href="/admin/project-resource-calendar/">Review actual calendar</a> · <a href="/admin/shared-tools/">Review tool readiness</a></p>';
  }
  root.querySelectorAll('.admin-table-wrap').forEach((node,index)=>{node.tabIndex=0;node.setAttribute('role','region');node.setAttribute('aria-label','Scrollable workshop table '+(index+1));});
  root.querySelectorAll('thead th').forEach(th=>th.scope='col');
  next.disabled=!data.has_more;previous.disabled=cursors.length<2;
 }
 async function load(reset=false){
  if(reset){cursors=[0];cursor=0;}
  abort?.abort();abort=new AbortController();const current=++epoch;data=null;next.disabled=previous.disabled=true;root.replaceChildren();root.setAttribute('aria-busy','true');announce('Reading live source records…');
  if(!window.DDAuth?.apiFetch){clearPrivate('Admin authentication helper unavailable.');return;}
  try{
   const r=await window.DDAuth.apiFetch('/api/admin/project-capacity-planner?cursor='+cursor+'&limit=20',{cache:'no-store',signal:abort.signal});
   if(current!==epoch)return;if(r.status===401||r.status===403){clearPrivate('Administrator session unavailable. Sign in and refresh.');return;}
   if(!(r.headers.get('content-type')||'').includes('application/json'))throw new Error('Unexpected server response (HTTP '+r.status+')');
   const value=await r.json();if(!r.ok||!value?.ok)throw new Error(value?.error||'Capacity read unavailable');
   if(current!==epoch)return;data=value;paint();root.setAttribute('aria-busy','false');announce('Workshop records loaded. '+data.projects.length+' projects in this page.');
  }catch(e){if(current!==epoch)return;data=null;root.replaceChildren();root.setAttribute('aria-busy','false');announce('Capacity data unavailable. Refresh to retry.');next.disabled=true;previous.disabled=cursors.length<2;}
 }
 el('capacityRefresh')?.addEventListener('click',()=>load(true));
 search?.addEventListener('input',paint);filter?.addEventListener('change',paint);
 next?.addEventListener('click',()=>{if(!data?.has_more)return;cursors.push(data.next_cursor);cursor=data.next_cursor;load();});
 previous?.addEventListener('click',()=>{if(cursors.length<2)return;cursors.pop();cursor=cursors[cursors.length-1];load();});
 load();
});
