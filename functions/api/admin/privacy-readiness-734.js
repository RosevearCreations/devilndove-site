// Build 734: original source-only independent receiver enrollment and signed ACK readiness.
import {getDb,jsonResponse} from '../_lib/adminAudit.js';
import {providerReady734} from '../auth/recovery-734.js';
import {verifiedAdminFromModule} from '../_lib/verifiedAdmin398.mjs';
import {BUILD729_PEERS,peerConfig729,digest728} from '../_lib/appModuleRoutes.js';
const reply=(status,data)=>jsonResponse({build:734,...data,external_privacy_sending_authorized:false,
 owner_activation_received:false,remote_deletion_proven:false,
 key_retirement_authorized:false},status,{'Cache-Control':'no-store'});
function validate(row,fields){
 if(!fields.split(' ').every(k=>Number.isSafeInteger(row?.[k])&&row[k]>=0))throw Error('Invalid aggregate');
}
export async function onRequestGet(c){
 const user=verifiedAdminFromModule(c),db=getDb(c.env||{});
 if(!user||!Number.isSafeInteger(Number(user.user_id))||Number(user.user_id)<1)
  return reply(401,{ok:false,status:'HOLD_VERIFIED_ADMIN_REQUIRED'});
 if(!db)return reply(503,{ok:false,status:'HOLD_ORIGINAL_D1_UNAVAILABLE'});
 if(new URL(c.request.url).searchParams.get('review')==='recovery735'){
  try{
   // No email addresses, tokens, fingerprints, provider IDs, customer IDs or source secrets.
   const metrics=await db.prepare(`SELECT
     COUNT(*) AS recent_reset_requests,
     COALESCE(SUM(CASE WHEN sent_at IS NOT NULL THEN 1 ELSE 0 END),0) AS provider_accepted,
     COALESCE(SUM(CASE WHEN sent_at IS NULL AND consumed_at IS NULL THEN 1 ELSE 0 END),0) AS unconfirmed_unsent,
     COALESCE(SUM(CASE WHEN sent_at IS NOT NULL AND consumed_at IS NULL
       AND expires_at>datetime('now') THEN 1 ELSE 0 END),0) AS active_unused,
     COALESCE(SUM(CASE WHEN consumed_at IS NOT NULL THEN 1 ELSE 0 END),0) AS claimed_or_invalidated,
     COALESCE(SUM(CASE WHEN consumed_at IS NULL AND
       expires_at<=datetime('now') THEN 1 ELSE 0 END),0) AS expired_without_claim
     FROM dnd_password_reset_tokens_734
     WHERE created_at>=datetime('now','-1 day')`).first();
   const rate=await db.prepare(`SELECT
     COUNT(*) AS attempts_24h,
     COALESCE(SUM(CASE WHEN action='reset_request' THEN 1 ELSE 0 END),0) AS reset_requests,
     COALESCE(SUM(CASE WHEN action='account_reminder' THEN 1 ELSE 0 END),0) AS account_reminders,
     COALESCE(SUM(CASE WHEN action='reset_redeem' THEN 1 ELSE 0 END),0) AS reset_redemptions_attempted
     FROM dnd_auth_recovery_attempts_734
     WHERE created_at>=datetime('now','-1 day')`).first();
   validate(metrics,'recent_reset_requests provider_accepted unconfirmed_unsent active_unused claimed_or_invalidated expired_without_claim');
   validate(rate,'attempts_24h reset_requests account_reminders reset_redemptions_attempted');
   const configured=providerReady734(c.env||{});
   return reply(200,{ok:true,build:735,
    status:configured?'READY_FOR_SUPERVISED_REAL_INBOX_PILOT':
       'HOLD_RESEND_PROVIDER_CONFIGURATION',
    original_d1_schema_verified:true,provider_configuration_present:configured,
    original_provider_acceptances_not_inbox_deliveries:metrics.provider_accepted,
    original_reset_requests_last_24h:metrics.recent_reset_requests,
    original_pending_unused_reset_links:metrics.active_unused,
    original_unconfirmed_unsent_reset_tokens:metrics.unconfirmed_unsent,
    original_claimed_or_invalidated_tokens:metrics.claimed_or_invalidated,
    original_expired_without_claim:metrics.expired_without_claim,
    original_abuse_attempts_last_24h:rate.attempts_24h,
    original_request_attempts_last_24h:rate.reset_requests,
    original_account_reminder_attempts_last_24h:rate.account_reminders,
    original_redeem_attempts_last_24h:rate.reset_redemptions_attempted,
    actual_external_inbox_delivery_verified:false,
    actual_independent_user_password_change_verified:false,
    genuine_owner_consented_inbox_pilot_pending:true,
    no_mail_sent_by_status_check:true,read_only:true,
    customer_identifiers_exposed:false,secret_values_exposed:false});
  }catch{
   return reply(503,{ok:false,build:735,status:'HOLD_ORIGINAL_RECOVERY_D1_SCHEMA_OR_READ_FAILURE',
    actual_external_inbox_delivery_verified:false,no_mail_sent_by_status_check:true,
    customer_identifiers_exposed:false,secret_values_exposed:false});
  }
 }

 const peers=[];
 for(const target of BUILD729_PEERS){
  const cfg=peerConfig729(c.env,target);
  let valid=false,proofId=null,proofAt=null,acks=null,held=null;
  try{
   if(cfg.ready){
    const row=await db.prepare(`SELECT proof_id,created_at,
     pinned_public_key_sha256,original_enrollment_receipt_sha256,
     observed_live_response,signature_verified
     FROM dnd_peer_enrollment_proofs_729
     WHERE peer_app=? ORDER BY created_at DESC LIMIT 1`).bind(target).first();
    const pin=await digest728('pinned-key:'+cfg.public_key);
    const receipt=await digest728('enrollment:'+cfg.receipt);
    const age=row?Date.now()-Date.parse(String(row.created_at).replace(' ','T')+'Z'):Infinity;
    valid=!!row&&Number(row.signature_verified)===1&&Number(row.observed_live_response)===1&&
     row.pinned_public_key_sha256===pin&&row.original_enrollment_receipt_sha256===receipt&&
     age>=0&&age<=7*86400000;
    if(valid){proofId=row.proof_id;proofAt=row.created_at;}
   }
   // Count each outbox event once even when both receipt paths witnessed it.
   const counts=await db.prepare(`SELECT COUNT(*) AS queued,COUNT(CASE WHEN
     EXISTS(SELECT 1 FROM dnd_withdrawal_acks_728 a WHERE a.event_id=w.event_id
       AND a.peer_app=w.target_app AND a.peer_signature_verified=1 AND a.observed_live_response=1)
     OR EXISTS(SELECT 1 FROM dnd_withdrawal_auto_acks_730 a WHERE a.event_id=w.event_id
       AND a.peer_app=w.target_app AND a.peer_signature_verified=1 AND a.observed_live_response=1)
     THEN 1 END) AS verified FROM dnd_withdrawal_outbox_728 w WHERE w.target_app=?`).bind(target).first();
   validate(counts,'queued verified');
   if(counts.verified>counts.queued)throw Error('Invalid receipts');
   acks=counts.verified;
   held=counts.queued-acks;
  }catch{valid=false;proofId=null;proofAt=null;}
  peers.push({peer_app:target,configuration_present:cfg.ready,
   state:acks===null?'HOLD_PEER_READ_FAILED':!cfg.ready?'HOLD_PEER_CONFIG_REQUIRED':!valid?'HOLD_ORIGINAL_FRESH_SIGNED_PEER_PROOF':
    'ORIGINAL_SIGNED_ENROLLMENT_PROOF_CURRENT',
   original_proof_id:proofId,original_proof_at:proofAt,
   original_verified_local_acks:acks,held_original_events:held,
   new_live_probe_performed:false,remote_content_erased_verified:false});
 }
 const allProofs=peers.length===3&&peers.every(p=>p.state==='ORIGINAL_SIGNED_ENROLLMENT_PROOF_CURRENT');
 // Build 739: local signed D1 receipts do not prove physical receiver ownership.
 if(new URL(c.request.url).searchParams.get('review')==='peer739'){
  return reply(200,{ok:true,build:739,read_only:true,
   status:allProofs?'HOLD_INDEPENDENT_THREE_MASTER_OWNER_ACCEPTANCE':
      'HOLD_MISSING_OR_STALE_ORIGINAL_MASTER_PROOFS',
   source_application:'devilndove',required_peers:3,
   configured_peers:peers.filter(x=>x.configuration_present).length,
   current_local_signed_proofs:peers.filter(x=>x.state==='ORIGINAL_SIGNED_ENROLLMENT_PROOF_CURRENT').length,
   peers:peers.map(x=>({peer_app:x.peer_app,state:x.state,
    configuration_present:x.configuration_present,original_proof_at:x.original_proof_at,
    original_verified_local_acks:x.original_verified_local_acks,
    held_original_events:x.held_original_events,
    independent_receiver_owner_attested:false,
    original_host_reboot_witness_verified:false,
    live_reporting_connection_verified:false,
    next_step:x.held_original_events===null?'RETRY_SOURCE_READ':!x.configuration_present?'ENROLL_ORIGINAL_CONFIG_PRIVATELY':
     x.state!=='ORIGINAL_SIGNED_ENROLLMENT_PROOF_CURRENT'?
      'PERFORM_OWNER_AUTHORIZED_ONE_USE_SIGNED_CHALLENGE':
      'OBTAIN_INDEPENDENT_ORIGINAL_RECEIVER_OWNER_ATTESTATION'})),
   independent_three_master_receiver_ack_verified:false,
   cross_application_statistics_enabled:false,
   original_windows_host_reboot_event_verified:false,
   customer_identifiers_exposed:false,new_live_probe_performed:false,
   external_call_performed:false,secret_values_exposed:false,
   automatic_privacy_dispatch_enabled:false,
   evidence_scope:'SOURCE_D1_LOCAL_SIGNED_PROOFS_NOT_RECEIVER_OWNER_CERTIFICATION'});
 }
 return reply(200,{ok:true,status:allProofs?'READY_FOR_SEPARATE_OWNER_ACTIVATION_REVIEW':
  'HOLD_PEER_ENROLLMENT_OR_SIGNED_PROOF',
  peers,scheduled_worker_deployed_by_this_read:false,
  sender_env_flag_on_pages_not_worker_authority:true,
  worker_environment_activation_verified:false,
  no_implicit_cross_app_release:true});
}
