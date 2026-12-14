// Build 764: private serialized purchase custody. No public issuance, invoices or stock writes.
import {getDb,getBearerToken,jsonResponse} from '../_lib/adminAudit.js';
import {makeCareTransferToken,hashCareTransferToken} from '../_lib/creationPassport764.mjs';
const reply=(data,status=200)=>jsonResponse(data,status,{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
const positive=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
async function member(ctx){
 const db=getDb(ctx.env),token=getBearerToken(ctx.request);
 if(!db||!token)return null;
 const u=await db.prepare("SELECT u.user_id FROM sessions s JOIN users u ON u.user_id=s.user_id WHERE (s.session_token=? OR s.token=?) AND julianday(s.expires_at)>julianday('now') AND u.is_active=1 AND lower(u.role)='member' AND NOT EXISTS(SELECT 1 FROM sessions other WHERE other.user_id<>s.user_id AND (other.session_token=? OR other.token=?) AND julianday(other.expires_at)>julianday('now')) LIMIT 1").bind(token,token,token,token).first();
 return positive(u?.user_id)?{db,uid:u.user_id}:null;
}
// Source checks are shared by every operation; do not infer ownership from email.
const SOURCE=`FROM maker_finished_pieces p JOIN maker_quality_attempts a ON a.maker_quality_attempt_id=p.maker_quality_attempt_id
 JOIN maker_finished_piece_claims c ON c.maker_finished_piece_id=p.maker_finished_piece_id
 JOIN order_items oi ON oi.order_item_id=c.order_item_id AND oi.product_id=p.product_id AND oi.quantity=1
 JOIN orders o ON o.order_id=oi.order_id
 WHERE c.action='sold' AND c.maker_finished_piece_claim_id=(SELECT MAX(x.maker_finished_piece_claim_id) FROM maker_finished_piece_claims x WHERE x.maker_finished_piece_id=p.maker_finished_piece_id)
 AND a.safety_state='safe' AND (SELECT decision FROM maker_quality_release_reviews r WHERE r.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY maker_quality_release_review_id DESC LIMIT 1)='approved_for_sale'
 AND lower(o.order_status)='fulfilled' AND lower(o.payment_status) IN ('paid','succeeded','completed','captured')
 AND NOT EXISTS(SELECT 1 FROM payments pay WHERE pay.order_id=o.order_id AND lower(pay.payment_status) IN ('refunded','partially_refunded'))`;
const VALID='EXISTS(SELECT 1 '+SOURCE+' AND p.maker_finished_piece_id=creation_passport_ownership.passport_id AND oi.order_item_id=creation_passport_ownership.original_order_item_id)';
export async function onRequestGet(ctx){
 try{
  const m=await member(ctx);if(!m)return reply({ok:false,error:'Member sign-in required.'},401);
  const owned=await m.db.prepare(`SELECT x.passport_id,x.owner_version,CASE WHEN x.transfer_hash IS NOT NULL AND x.transfer_expires_ms>CAST(strftime('%s','now') AS INTEGER)*1000 THEN x.transfer_expires_ms ELSE NULL END AS pending_offer_expires_ms,p.serial_code,p.variant_label,p.edition_label FROM creation_passport_ownership x JOIN maker_finished_pieces p ON p.maker_finished_piece_id=x.passport_id WHERE x.owner_user_id=? AND EXISTS(SELECT 1 ${SOURCE} AND p.maker_finished_piece_id=x.passport_id AND oi.order_item_id=x.original_order_item_id) ORDER BY x.passport_id DESC LIMIT 100`).bind(m.uid).all();
  const eligible=await m.db.prepare(`SELECT p.maker_finished_piece_id AS passport_id,p.serial_code ${SOURCE} AND o.user_id=? AND NOT EXISTS(SELECT 1 FROM creation_passport_ownership x WHERE x.passport_id=p.maker_finished_piece_id) ORDER BY p.maker_finished_piece_id DESC LIMIT 100`).bind(m.uid).all();
  if(owned?.success===false||eligible?.success===false||!Array.isArray(owned?.results)||!Array.isArray(eligible?.results))return reply({ok:false,error:'Passport records temporarily unavailable.'},503);
  return reply({ok:true,build:804,owned:owned.results,eligible:eligible.results,member_reference:m.uid,public_authenticity_available:false});
 }catch{return reply({ok:false,error:'Passport records temporarily unavailable.'},503);}
}
export async function onRequestPost(ctx){
 try{
  if(ctx.request.headers.get('Origin')!==new URL(ctx.request.url).origin)return reply({ok:false,error:'Same-origin action required.'},403);
  const m=await member(ctx);if(!m)return reply({ok:false,error:'Member sign-in required.'},401);
  let b;try{b=await ctx.request.json();}catch{return reply({ok:false,error:'Invalid request.'},400);}
  if(!b||!positive(b.passport_id))return reply({ok:false,error:'Choose a valid passport.'},400);
  const p=b.passport_id,db=m.db,uid=m.uid,now=Date.now();let result,token;
  if(b.action==='issue'){
   result=await db.prepare(`INSERT INTO creation_passport_ownership(passport_id,original_order_item_id,owner_user_id) SELECT p.maker_finished_piece_id,oi.order_item_id,o.user_id ${SOURCE} AND p.maker_finished_piece_id=? AND o.user_id=? AND NOT EXISTS(SELECT 1 FROM creation_passport_ownership x WHERE x.passport_id=p.maker_finished_piece_id)`).bind(p,uid).run();
  }else{
   if(!positive(b.owner_version))return reply({ok:false,error:'Refresh the passport version.'},400);
   const v=b.owner_version;
   if((b.action==='offer'||b.action==='accept')&&b.transfer_consent!==true)return reply({ok:false,error:'Explicit private care-transfer consent is required.'},400);
   if(b.action==='offer'){
    if(!positive(b.recipient_reference)||b.recipient_reference===uid)return reply({ok:false,error:'Choose a different member reference.'},400);
    token=makeCareTransferToken();const hash=await hashCareTransferToken(token);
    result=await db.prepare(`UPDATE creation_passport_ownership SET transfer_hash=?,transfer_expires_ms=?,transfer_recipient_user_id=? WHERE passport_id=? AND owner_user_id=? AND owner_version=? AND (transfer_hash IS NULL OR transfer_expires_ms<=?) AND ${VALID}`).bind(hash,now+86400000,b.recipient_reference,p,uid,v,now).run();
   }else if(b.action==='revoke'){
    if(!positive(b.expected_offer_expires_ms))return reply({ok:false,error:'Refresh the current transfer offer before revoking.'},400);
    result=await db.prepare("UPDATE creation_passport_ownership SET transfer_hash=NULL,transfer_expires_ms=NULL,transfer_recipient_user_id=NULL WHERE passport_id=? AND owner_user_id=? AND owner_version=? AND transfer_hash IS NOT NULL AND transfer_expires_ms=?").bind(p,uid,v,b.expected_offer_expires_ms).run();
   }else if(b.action==='accept'){
    let hash;try{hash=await hashCareTransferToken(b.token);}catch{return reply({ok:false,error:'Invalid transfer.'},400);}
    result=await db.prepare(`UPDATE creation_passport_ownership SET owner_user_id=?,owner_version=owner_version+1,transfer_hash=NULL,transfer_expires_ms=NULL,transfer_recipient_user_id=NULL WHERE passport_id=? AND transfer_recipient_user_id=? AND transfer_hash=? AND transfer_expires_ms>? AND owner_version=? AND ${VALID}`).bind(uid,p,uid,hash,now,v).run();
   }else return reply({ok:false,error:'Unsupported passport action.'},400);
  }
  if(Number(result?.meta?.changes)!==1)return reply({ok:false,error:'Passport action not confirmed. Check eligibility or refresh.'},409);
  return reply({ok:true,build:804,action:b.action,passport_id:p,...(token?{transfer_token:token,expires_ms:now+86400000,owner_version:b.owner_version}:{})});
 }catch{return reply({ok:false,error:'Passport action not confirmed.'},409);}
}
