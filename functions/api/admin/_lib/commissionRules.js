export const EVENTS=Object.freeze(['intake_review','quote_review','revision_review','deposit_request_review','customer_proof_review','handoff_review','progress_approval']);
export const STAGES=Object.freeze(['request_received','design_review','quote_in_review','production_planning','production_in_progress','quality_review','fulfillment_preparation']);
export const positive=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0;
export function eventGuard(kind,sources){
 if(!EVENTS.includes(kind))return 'UNSUPPORTED_KIND';
 if(kind==='quote_review'&&!sources.quote)return 'SOURCE_QUOTE_REQUIRED';
 if(kind==='revision_review'&&!sources.revision)return 'SOURCE_REVISION_REQUIRED';
 if(kind==='deposit_request_review'&&!sources.paymentRequest)return 'SOURCE_PAYMENT_REQUEST_DRAFT_REQUIRED';
 if(kind==='customer_proof_review'&&sources.proof?.proof_status!=='approved')return 'CUSTOMER_PROOF_NOT_APPROVED';
 if(kind==='handoff_review'&&(!sources.job||!(sources.requestStatus==='accepted'||sources.proof?.proof_status==='approved')))return 'ACCEPTANCE_AND_JOB_DRAFT_REQUIRED';
 if(kind==='progress_approval'&&(!sources.activeOrderLink||!STAGES.includes(sources.stage)))return 'ORDER_LINK_AND_PROGRESS_STAGE_REQUIRED';
 if(kind==='progress_approval'&&['production_in_progress','quality_review'].includes(sources.stage)&&!sources.actualEvidence)return 'ACTUAL_PRODUCTION_EVIDENCE_REQUIRED';
 return null;
}

// Build 799: bounded source review, not an availability or delivery commitment.
export const commissionBookingsSql=`SELECT b.creative_resource_calendar_entry_id,b.resource_site_item_inventory_id,b.creative_project_operation_id,b.starts_at_utc,b.ends_at_utc,
 CASE WHEN EXISTS(SELECT 1 FROM site_item_inventory i WHERE i.site_item_inventory_id=b.resource_site_item_inventory_id AND COALESCE(i.is_active,1)=1 AND LOWER(TRIM(COALESCE(i.source_type,'')))='tool') THEN 1 ELSE 0 END resource_active,
 CASE WHEN EXISTS(SELECT 1 FROM creative_project_operations o WHERE o.creative_project_operation_id=b.creative_project_operation_id AND o.creative_work_project_id=b.creative_work_project_id AND o.plan_status<>'retired') THEN 1 ELSE 0 END operation_matched,
 (SELECT COUNT(*) FROM creative_resource_calendar_entries x WHERE x.resource_site_item_inventory_id=b.resource_site_item_inventory_id AND x.creative_resource_calendar_entry_id<>b.creative_resource_calendar_entry_id AND x.entry_status='active' AND x.entry_kind IN ('project_booking','maintenance','resource_hold') AND x.starts_at_utc<b.ends_at_utc AND x.ends_at_utc>b.starts_at_utc) overlap_count
 FROM creative_resource_calendar_entries b WHERE b.creative_work_project_id=? AND b.entry_status='active' AND b.entry_kind='project_booking' AND b.starts_at_utc<? AND b.ends_at_utc>? ORDER BY b.starts_at_utc,b.creative_resource_calendar_entry_id LIMIT 101`;
const dateOnly=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
export function commissionScheduleReview({request={},quote=null,shares=[],proofs=[],revisions=[],job=null,project=null,forecast=null,bookings=[],from=null,to=null,now=Date.now(),truncated=false}={}){
 const holds=new Set(),customerDate=dateOnly(request.deadline_date),latest=shares[0],proof=proofs[0];
 if(!customerDate)holds.add('REQUESTED_DATE_UNKNOWN');
 if(!latest||latest.share_status!=='accepted'||!latest.accepted_at||latest.voided_at||latest.expired_at||latest.quote_draft_id!==quote?.custom_request_quote_draft_id||latest.quote_total_cents!==quote?.quote_total_cents||quote?.quote_status!=='accepted')holds.add('CURRENT_QUOTE_ACCEPTANCE_UNVERIFIED');
 const lastChange=revisions.find(r=>r.revision_type==='customer_change_requested'),lastAcceptance=revisions.find(r=>r.revision_type==='quote_accepted');
 if(lastChange&&(!lastAcceptance||lastChange.custom_request_quote_revision_id>lastAcceptance.custom_request_quote_revision_id))holds.add('CHANGE_REQUEST_REVIEW');
 if(!proof||proof.proof_status!=='approved'||Number(proof.internal_production_approval_required)===1&&proof.internal_production_approval_status!=='approved')holds.add('CURRENT_PROOF_REVIEW');
 if(!job||job.source_quote_draft_id!==quote?.custom_request_quote_draft_id)holds.add('JOB_QUOTE_LINK_UNVERIFIED');
 if(!project||project.project_status==='archived'||!forecast)holds.add('PROJECT_PLAN_UNAVAILABLE');
 if(truncated||bookings.length>100)holds.add('SOURCE_SCOPE_TRUNCATED');
 if(!forecast?.recorded_deadline)holds.add('WORKSHOP_DEADLINE_UNKNOWN');
 if(forecast?.recorded_deadline&&Date.parse(forecast.recorded_deadline)<=now&&forecast.open_count!==0)holds.add('WORKSHOP_DEADLINE_DUE');
 if(forecast?.issues?.length)holds.add('DEPENDENCY_REVIEW');
 if(forecast?.deadline_state==='PLAN EXCEEDS DEADLINE EVEN WITHOUT WAITING')holds.add('OPTIMISTIC_PLAN_EXCEEDS_DEADLINE');
 const shown=bookings.slice(0,100).map(b=>{
 const valid=typeof b.starts_at_utc==='string'&&typeof b.ends_at_utc==='string'&&Number.isFinite(Date.parse(b.starts_at_utc))&&Number.isFinite(Date.parse(b.ends_at_utc))&&Date.parse(b.starts_at_utc)<Date.parse(b.ends_at_utc);
 if(!valid||b.resource_active!==1||b.operation_matched!==1)holds.add('BOOKING_SOURCE_REVIEW');
 if(b.overlap_count>0)holds.add('BOOKING_OVERLAP_REVIEW');
 return {booking_id:b.creative_resource_calendar_entry_id,resource_id:b.resource_site_item_inventory_id,operation_id:b.creative_project_operation_id,starts_at_utc:b.starts_at_utc,ends_at_utc:b.ends_at_utc,overlap_count:b.overlap_count,source_matched:valid&&b.resource_active===1&&b.operation_matched===1};
 });
 const covered=new Set(shown.filter(b=>b.source_matched&&b.overlap_count===0&&Date.parse(b.starts_at_utc)>=now).map(b=>b.operation_id));
 const open=(forecast?.pending||[]).filter(p=>p.work_status!=='completed');
 if(open.some(p=>!covered.has(p.operation_id)))holds.add('OPEN_OPERATIONS_WITHOUT_RECORDED_FUTURE_BOOKING');
 // Even clean calendar records cannot prove staffing, physical machine availability or customer acceptance.
 holds.add('PHYSICAL_CAPACITY_AND_CUSTOMER_PROMISE_UNVERIFIED');
 return {build:799,state:'REVIEW_REQUIRED',requested_date:customerDate,workshop_deadline_utc:forecast?.recorded_deadline??null,quote_version:latest?.version_number??null,
  optimistic_dependency_minutes:forecast?.dependency_only_minutes??null,dependency_issues:forecast?.issues||[],open_operations:forecast?forecast.open_count:null,
  open_operations_without_recorded_future_booking:forecast?open.filter(p=>!covered.has(p.operation_id)).length:null,window:{from,to},bookings:shown,holds:[...holds],truncated:truncated||bookings.length>100,
  customer_promise_verified:false,physical_capacity_verified:false,customer_notification_sent:false,payment_settlement_verified:false};
}
