// Build 378. Pure, read-only cross-project capacity interpretation. Never infer calendar availability.
const number = value => Number(value || 0) || 0;
const text = value => String(value ?? '');
export function buildCapacityReport({projects=[],stations=[],storyLinks=[],requirements=[],truncated={}}) {
  const byProject = new Map(projects.map(p => [number(p.creative_work_project_id), {
    id:number(p.creative_work_project_id), key:text(p.project_key), title:text(p.project_title),
    status:text(p.project_status), workstation_ids:[], unmapped_equipment:[], operation_demands:0,
    maker_story_station_links:0
  }]));
  const byStation = new Map(stations.map(s => [number(s.site_item_inventory_id),{
    id:number(s.site_item_inventory_id), name:text(s.item_name), process_name:text(s.process_name),
    demand_projects:new Set(), sources:new Set(), competing_project_count:0,
    capacity_state:'AVAILABILITY_UNVERIFIED', actual_booking_count:null
  }]));
  const relations=new Set();
  function attach(projectId,stationId,source) {
    const p=byProject.get(number(projectId)),s=byStation.get(number(stationId));
    if(!p || !s) return false;
    const key=p.id+':'+s.id;
    if(!relations.has(key)){relations.add(key);p.workstation_ids.push(s.id);s.demand_projects.add(p.id);}
    s.sources.add(source);
    return true;
  }
  for(const link of storyLinks) {
    const p=byProject.get(number(link.creative_work_project_id));
    if(p){p.maker_story_station_links++;attach(p.id,link.site_item_inventory_id,'maker_story_reference');}
  }
  const seenRequirements=new Set();
  for(const row of requirements) {
    const p=byProject.get(number(row.creative_work_project_id));
    if(!p)continue;
    const resourceId=number(row.creative_project_operation_resource_id);
    if(!seenRequirements.has(resourceId)){seenRequirements.add(resourceId);p.operation_demands++;}
    if(!attach(p.id,row.station_id,'operation_resource')) {
      const identity=resourceId+':'+number(row.site_item_inventory_id);
      if(!p.unmapped_equipment.some(x=>x.identity===identity))p.unmapped_equipment.push({
        identity, resource_id:number(row.site_item_inventory_id),name:text(row.item_name),
        operation_title:text(row.operation_title),reason:'NO_ACTIVE_STATION_MATCH'
      });
    }
  }
  for(const p of byProject.values())p.workstation_ids.sort((a,b)=>a-b);
  const resolvedStations=[...byStation.values()].map(s=>{
    const projectIds=[...s.demand_projects].sort((a,b)=>a-b);
    return {id:s.id,name:s.name,process_name:s.process_name,demand_project_ids:projectIds,
      sources:[...s.sources].sort(),competing_project_count:projectIds.length,
      shared_demand:projectIds.length>1,capacity_state:s.capacity_state,
      actual_booking_count:null,actual_available_slots:null};
  });
  return {
    projects:[...byProject.values()],
    workstations:resolvedStations,
    summary:{
      loaded_projects:byProject.size,station_tools:byStation.size,
      stations_with_demand:resolvedStations.filter(s=>s.demand_project_ids.length>0).length,
      shared_demand_stations:resolvedStations.filter(s=>s.shared_demand).length,
      projects_with_unmapped_equipment:[...byProject.values()].filter(p=>p.unmapped_equipment.length>0).length
    },
    completeness:{station_catalog_truncated:!!truncated.stations,
      story_link_rows_truncated:!!truncated.storyLinks,
      operation_resource_rows_truncated:!!truncated.requirements},
    interpretation:'SHARED_DEMAND_NOT_SIMULTANEOUS_BOOKING',
    availability:'UNVERIFIED_NO_CANONICAL_RESERVATION_OR_TIME_WINDOW',
    allocations_created:0
  };
}

 // Build 786 — one row per operation before project aggregation; no resource-multiplication.
 export const workloadSql=`WITH scoped AS (
 SELECT o.creative_work_project_id,o.creative_project_operation_id,o.plan_status,o.planned_duration_minutes,
 COALESCE((SELECT e.to_status FROM creative_work_order_events e WHERE e.creative_work_project_id=o.creative_work_project_id AND e.creative_project_operation_id=o.creative_project_operation_id AND e.event_kind='transition' ORDER BY e.creative_work_order_event_id DESC LIMIT 1),'not_started') work_status,
 (SELECT SUM(e.minutes_worked) FROM creative_work_order_events e WHERE e.creative_work_project_id=o.creative_work_project_id AND e.creative_project_operation_id=o.creative_project_operation_id AND e.event_kind='time') recorded_minutes
 FROM creative_project_operations o JOIN creative_work_projects p ON p.creative_work_project_id=o.creative_work_project_id
 WHERE o.creative_work_project_id>? AND o.creative_work_project_id<=? AND COALESCE(p.project_status,'active')<>'archived' AND o.plan_status<>'retired'
 ), totals AS (
 SELECT creative_work_project_id,COUNT(*) operation_count,
 SUM(CASE WHEN work_status<>'completed' THEN 1 ELSE 0 END) open_operations,
 SUM(CASE WHEN work_status<>'completed' AND (plan_status='blocked' OR work_status='blocked') THEN 1 ELSE 0 END) blocked_operations,
 SUM(CASE WHEN work_status<>'completed' AND (planned_duration_minutes IS NULL OR planned_duration_minutes<0) THEN 1 ELSE 0 END) missing_open_estimates,
 SUM(CASE WHEN work_status<>'completed' AND planned_duration_minutes>=0 THEN planned_duration_minutes END) known_open_planned_minutes,
 SUM(recorded_minutes) recorded_minutes,
 SUM(CASE WHEN work_status<>'completed' THEN recorded_minutes END) open_recorded_minutes
 FROM scoped GROUP BY creative_work_project_id)
 SELECT p.creative_work_project_id,t.operation_count,t.open_operations,t.blocked_operations,t.missing_open_estimates,t.known_open_planned_minutes,t.recorded_minutes,t.open_recorded_minutes,
 (SELECT MIN(e.ends_at_utc) FROM creative_resource_calendar_entries e WHERE e.creative_work_project_id=p.creative_work_project_id AND e.entry_kind='project_deadline' AND e.entry_status='active') recorded_deadline,
 (SELECT COUNT(*) FROM creative_resource_calendar_entries e WHERE e.creative_work_project_id=p.creative_work_project_id AND e.entry_kind='project_booking' AND e.entry_status='active' AND e.starts_at_utc<? AND e.ends_at_utc>?) upcoming_bookings,
 (SELECT COUNT(*) FROM creative_resource_calendar_entries e WHERE e.creative_work_project_id=p.creative_work_project_id AND e.entry_kind='project_booking' AND e.entry_status='active' AND e.starts_at_utc<? AND e.ends_at_utc>? AND EXISTS(SELECT 1 FROM creative_resource_calendar_entries h WHERE h.resource_site_item_inventory_id=e.resource_site_item_inventory_id AND h.entry_status='active' AND h.entry_kind IN ('maintenance','resource_hold') AND h.starts_at_utc<e.ends_at_utc AND h.ends_at_utc>e.starts_at_utc)) maintenance_conflicts
 FROM creative_work_projects p LEFT JOIN totals t ON t.creative_work_project_id=p.creative_work_project_id WHERE p.creative_work_project_id>? AND p.creative_work_project_id<=? AND COALESCE(p.project_status,'active')<>'archived' ORDER BY p.creative_work_project_id LIMIT 26`;
 export function workloadReview(row,now){
 const open=row.open_operations??null,deadline=row.recorded_deadline,parsed=typeof deadline==='string'?Date.parse(deadline):NaN;
 const valid=Number.isFinite(parsed)&&new Date(parsed).toISOString().replace('.000Z','Z')===deadline;
 const priority=open===0?'NO OPEN OPERATIONS':row.maintenance_conflicts>0||row.blocked_operations>0?'BLOCKER REVIEW':!valid?'DEADLINE UNKNOWN':parsed<=now?'OVERDUE / DUE NOW':parsed<=now+7*86400000?'DUE WITHIN 7 DAYS':'PLANNED DEADLINE';
 return {...row,priority,recorded_deadline:valid?deadline:null,open_estimates_complete:open!==null&&row.missing_open_estimates===0,actual_capacity_verified:false};
 }

 // Build 787: dependency-only optimistic elapsed time, never a delivery promise.
 export function dependencyForecast(ops,edges,deadline,now,truncated=false){
 const map=new Map(ops.map(o=>[o.creative_project_operation_id,o])),parents=new Map(),issues=new Set(),visiting=new Set(),memo=new Map();
 if(truncated)issues.add('Operation or dependency scope truncated');
 if(!ops.length)issues.add('No active operation plans');
 for(const e of edges){
  const id=e.creative_project_operation_id,p=e.matched_predecessor_id;
  if(!map.has(id)||!map.has(p)){issues.add('Missing, retired or foreign predecessor');continue;}
  if(!parents.has(id))parents.set(id,[]);parents.get(id).push(p);
 }
 const open=ops.filter(o=>o.work_status!=='completed');
 const pending=ops.map(o=>({operation_id:o.creative_project_operation_id,title:o.operation_title,work_status:o.work_status,unmet_predecessors:(parents.get(o.creative_project_operation_id)||[]).filter(p=>map.get(p).work_status!=='completed').length}));
 for(const o of open){
  if(!['not_started','ready'].includes(o.work_status)||o.plan_status==='blocked'||o.plan_status==='draft')issues.add('Blocked, draft, cancelled or partially executed operation requires review');
  if(!Number.isFinite(o.planned_duration_minutes)||o.planned_duration_minutes<0)issues.add('Missing or invalid planned duration');
 }
 function visit(id){
  if(visiting.has(id)){issues.add('Dependency cycle');return 0;}
  if(memo.has(id))return memo.get(id);
  visiting.add(id);const o=map.get(id),ps=parents.get(id)||[];
  const before=Math.max(0,...ps.map(visit));visiting.delete(id);
  if(o.work_status==='completed'&&ps.some(p=>map.get(p).work_status!=='completed'))issues.add('Completed operation has unfinished predecessor');
  const value=o.work_status==='completed'?0:before+(Number.isFinite(o.planned_duration_minutes)?Math.max(0,o.planned_duration_minutes):0);
  memo.set(id,value);return value;
 }
 const longest=Math.max(0,...ops.map(o=>visit(o.creative_project_operation_id)));
 const validDeadline=typeof deadline==='string'&&Number.isFinite(Date.parse(deadline))&&new Date(deadline).toISOString().replace('.000Z','Z')===deadline;
 const optimistic=issues.size?null:longest,possible=optimistic!==null&&Number.isFinite(now+optimistic*60000)&&Math.abs(now+optimistic*60000)<=8640000000000000;
 const finish=possible&&open.length?new Date(now+optimistic*60000).toISOString():null;
 return {pending,issues:[...issues],open_count:open.length,dependency_only_minutes:possible?optimistic:null,optimistic_finish:finish,recorded_deadline:validDeadline?deadline:null,deadline_state:!open.length&&ops.length&&!issues.size?'NO OPEN OPERATIONS':!validDeadline?'DEADLINE UNKNOWN':Date.parse(deadline)<=now?'OVERDUE / DUE NOW':!finish?'FORECAST UNAVAILABLE':Date.parse(finish)>Date.parse(deadline)?'PLAN EXCEEDS DEADLINE EVEN WITHOUT WAITING':'DEADLINE NOT PROVEN',delivery_verified:false};
 }

// Build 796: bounded page portfolio, no unit conversion or financial inference.
export const portfolioRunsSql=`SELECT TRIM(COALESCE(r.quantity_unit,'')) unit,COUNT(*) run_count,
 SUM(CASE WHEN typeof(r.actual_quantity) IN ('integer','real') AND r.actual_quantity>=0 THEN r.actual_quantity END) known_actual,
 SUM(CASE WHEN typeof(r.accepted_quantity) IN ('integer','real') AND r.accepted_quantity>=0 THEN r.accepted_quantity END) known_accepted,
 SUM(CASE WHEN typeof(r.actual_quantity) IN ('integer','real') AND r.actual_quantity>=0 THEN 0 ELSE 1 END) missing_actual,
 SUM(CASE WHEN typeof(r.accepted_quantity) IN ('integer','real') AND r.accepted_quantity>=0 THEN 0 ELSE 1 END) missing_accepted
 FROM creative_project_production_runs r JOIN creative_work_projects p ON p.creative_work_project_id=r.creative_work_project_id
 WHERE r.creative_work_project_id>? AND r.creative_work_project_id<=? AND COALESCE(p.project_status,'active')<>'archived' AND r.run_status='reviewed'
 GROUP BY TRIM(COALESCE(r.quantity_unit,'')) ORDER BY unit LIMIT 101`;
export function portfolioSummary(projects,workload,units,{cursor=0,hasMore=false,total=0}={}){
 const statuses=new Map();
 for(const p of projects){const status=p.project_status||'unknown';statuses.set(status,(statuses.get(status)||0)+1);}
 const sumKnown=key=>{const known=workload.filter(r=>Number.isFinite(r[key])&&r[key]>=0);return {value:known.length?known.reduce((n,r)=>n+r[key],0):null,missing_projects:workload.length-known.length};};
 const quantities=units.slice(0,100).map(r=>({unit:r.unit||null,run_count:r.run_count,
 known_actual:r.unit?r.known_actual:null,known_accepted:r.unit?r.known_accepted:null,
 missing_actual:r.missing_actual,missing_accepted:r.missing_accepted}));
 return {build:796,scope:'LOADED_PROJECT_PAGE',loaded_projects:projects.length,total_non_archived_projects:total,
 full_project_scope:cursor===0&&!hasMore&&projects.length===total,
 status_counts:[...statuses].map(([status,count])=>({status,count})),
 blocked_projects:workload.filter(r=>r.blocked_operations>0||r.maintenance_conflicts>0).length,
 unknown_operation_projects:workload.filter(r=>r.operation_count==null).length,
 recorded_labour_minutes:sumKnown('recorded_minutes'),known_open_plan_minutes:sumKnown('known_open_planned_minutes'),
 projects_with_incomplete_open_estimates:workload.filter(r=>!r.open_estimates_complete).length,
 reviewed_run_quantities:quantities,unit_groups_truncated:units.length>100,
 financial_totals_verified:false,physical_completion_verified:false};
}

 // Build 809: bounded project-page management review, source observations only.
 export const managementReviewSql=ids=>`SELECT p.creative_work_project_id,
 (SELECT COUNT(*) FROM maker_quality_attempts a WHERE a.creative_work_project_id=p.creative_work_project_id) quality_attempts,
 (SELECT COUNT(*) FROM maker_quality_attempts a WHERE a.creative_work_project_id=p.creative_work_project_id AND a.outcome IN ('reject','scrap','salvage','abandoned')) historical_failures,
 (SELECT COUNT(*) FROM maker_quality_attempts a WHERE a.creative_work_project_id=p.creative_work_project_id AND a.outcome IN ('first_quality','second_quality') AND (a.safety_state<>'safe' OR COALESCE((SELECT q.decision FROM maker_quality_release_reviews q WHERE q.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY q.maker_quality_release_review_id DESC LIMIT 1),'hold')<>'approved_for_sale')) quality_review_candidates,
 (SELECT COUNT(*) FROM maker_project_cost_reviews c WHERE c.creative_work_project_id=p.creative_work_project_id) cost_reviews,
 (SELECT COUNT(DISTINCT l.custom_request_id) FROM creative_project_manufacturing_lifecycles l WHERE l.creative_work_project_id=p.creative_work_project_id AND l.custom_request_id IS NOT NULL) commission_links
 FROM creative_work_projects p WHERE p.creative_work_project_id IN (${ids.map(()=>'?').join(',')}) AND COALESCE(p.project_status,'active')<>'archived' ORDER BY p.creative_work_project_id`;
 export function managementReview(projects,workload,evidence,ledgers,{partial=false}={}){
 const map=new Map(evidence.map(r=>[r.creative_work_project_id,r])),work=new Map(workload.map(r=>[r.creative_work_project_id,r]));
 const result=projects.map(p=>{
 const id=p.creative_work_project_id,e=map.get(id),w=work.get(id),l=ledgers.get(id),signals=[];
 const add=(code,domain,detail)=>signals.push({code,domain,detail});
 if(!w||w.operation_count==null)add('WORK_PLAN_UNKNOWN','planning','No operation evidence');
 else {if(w.blocked_operations>0)add('BLOCKED_OPERATIONS','planning',w.blocked_operations);if(w.maintenance_conflicts>0)add('MAINTENANCE_CONFLICT','planning',w.maintenance_conflicts);if(w.open_operations>0&&!w.open_estimates_complete)add('ESTIMATE_INCOMPLETE','planning',w.missing_open_estimates??null);if(w.open_operations>0&&(!w.recorded_deadline||w.priority==='OVERDUE / DUE NOW'))add('DEADLINE_REVIEW','fulfilment',w.recorded_deadline||'Unknown deadline');}
 if(!e)add('SOURCE_UNAVAILABLE','evidence','Project source missing');
 else {if(!e.quality_attempts)add('QUALITY_NOT_RECORDED','quality','No recorded attempts');if(e.quality_review_candidates>0)add('QUALITY_REVIEW_CANDIDATES','quality',e.quality_review_candidates);if(!e.cost_reviews)add('COST_REVIEW_MISSING','finance','No saved cost review');if(e.commission_links>0)add('COMMISSION_HANDOFF_REVIEW','fulfilment',e.commission_links);}
 if(!l)add('LEDGER_READ_UNAVAILABLE','finance','Original ledger review unavailable');
 else if(l.truncated||l.exceptions>0)add('LEDGER_REVIEW_REQUIRED','finance',l.exceptions+(l.truncated?' (partial ledger)':''));
 return {project_id:id,title:p.project_title,signals,historical_quality_failures:e?.historical_failures??null,ledger_state:l?.state??'UNAVAILABLE',commission_links:e?.commission_links??null,independent_closure:false};
 });
 return {build:809,scope:'LOADED_PROJECT_PAGE',partial,projects:result,projects_with_signals:result.filter(r=>r.signals.length).length,closure_verified:false,financial_ledger_verified:false,delivery_verified:false};
 }
