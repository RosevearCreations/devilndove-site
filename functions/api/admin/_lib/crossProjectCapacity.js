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
