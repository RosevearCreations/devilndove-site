// File: /functions/api/custom-request-quote.js
// Public quote preview/response endpoint. Schema is Release 461 migration-owned.
import { hasCustomRequestQuoteSchema } from './_lib/customRequestCommerceSchemaReadiness.js';
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
function clean(value,limit=1200){const text=String(value??'').replace(/\s+/g,' ').trim();return text.length>limit?text.slice(0,limit).trim():text;}
function money(cents){return(Number(cents||0)/100).toLocaleString('en-CA',{style:'currency',currency:'CAD'});}
function key(prefix){return`${prefix}_${Date.now().toString(36)}_${crypto.randomUUID().replace(/-/g,'')}`;}
function rows(result){return Array.isArray(result?.results)?result.results:[];}
async function event(db,requestId,type,note){await db.prepare(`INSERT INTO custom_request_conversion_events (custom_request_id, conversion_type, target_table, event_notes, created_at) VALUES (?, ?, 'custom_request_quote_share_links', ?, CURRENT_TIMESTAMP)`).bind(Number(requestId||0),type,note||null).run().catch(()=>null);}
async function loadQuote(db,token){
  const link=await db.prepare(`SELECT * FROM custom_request_quote_share_links WHERE share_token=? LIMIT 1`).bind(token).first().catch(()=>null);
  if(!link||['void','expired'].includes(String(link.share_status||'').toLowerCase())||link.voided_at||link.expired_at)return null;
  const request=await db.prepare(`SELECT request_key, request_type, product_interest, deadline_date, status FROM custom_requests WHERE custom_request_id=? LIMIT 1`).bind(Number(link.custom_request_id||0)).first().catch(()=>null);
  const quoteDraft=await db.prepare(`SELECT * FROM custom_request_quote_drafts WHERE custom_request_quote_draft_id=? AND custom_request_id=? LIMIT 1`).bind(Number(link.quote_draft_id||0),Number(link.custom_request_id||0)).first();
  if(!request||!quoteDraft)return null;
  const lineItems=quoteDraft?rows(await db.prepare(`SELECT * FROM custom_request_quote_line_items WHERE quote_draft_id=? AND custom_request_id=? AND COALESCE(line_status,'active') <> 'void' ORDER BY sort_order, custom_request_quote_line_item_id LIMIT 201`).bind(Number(quoteDraft.custom_request_quote_draft_id||0),Number(link.custom_request_id)).all()):[];
  const candidates=await db.prepare(`SELECT candidate_type, amount_cents, currency, due_date, description, candidate_status,source_payload_json FROM custom_request_payment_candidates WHERE custom_request_id=? AND quote_draft_id=? AND candidate_status NOT IN ('void','cancelled','superseded') ORDER BY CASE candidate_type WHEN 'deposit' THEN 1 ELSE 2 END, custom_request_payment_candidate_id LIMIT 51`).bind(Number(link.custom_request_id||0),Number(link.quote_draft_id)).all();
  const batchTerms=quoteDraft?await db.prepare(`SELECT * FROM custom_request_quote_batch_terms WHERE quote_draft_id=? LIMIT 1`).bind(Number(quoteDraft.custom_request_quote_draft_id||0)).first():null;
  const quantityTiers=batchTerms?rows(await db.prepare(`SELECT tier_label,min_quantity,max_quantity,unit_amount_cents,is_selected,assumption_note,sort_order FROM custom_request_quote_quantity_tiers WHERE custom_request_quote_batch_terms_id=? ORDER BY sort_order,min_quantity,custom_request_quote_quantity_tier_id LIMIT 101`).bind(Number(batchTerms.custom_request_quote_batch_terms_id||0)).all()):[];
  if(lineItems.length>200||!Array.isArray(candidates?.results)||candidates.results.length>50||quantityTiers.length>100)throw Error('QUOTE_SCOPE_UNAVAILABLE');
  return{link,request,quote_draft:quoteDraft,quote_line_items:lineItems,payment_candidates:candidates.results,batch_terms:batchTerms,quantity_tiers:quantityTiers};
}
function publicPayload(loaded){
  const{link,request,quote_draft,quote_line_items,payment_candidates,batch_terms,quantity_tiers}=loaded;const effectiveExpiresAt=expiryOf(loaded);const expired=effectiveExpiresAt===null||effectiveExpiresAt!==''&&Date.parse(effectiveExpiresAt)<=Date.now()||Boolean(link.expired_at);const status=expired&&['active','viewed'].includes(link.share_status)?'expired':link.share_status;
  return{ok:true,quote:{share_status:status,version_number:link.version_number,deposit_plan:depositPlan(loaded),title:link.title||request?.product_interest||'Custom Devil n Dove request',customer_name:link.customer_name||'',request_type:request?.request_type||'',requested_deadline:request?.deadline_date||'',quote_total_cents:Number(link.quote_total_cents??0),quote_total_label:money(link.quote_total_cents??0),material_cost_cents:Number(quote_draft?.material_cost_cents||0),material_cost_label:money(quote_draft?.material_cost_cents||0),labor_cost_cents:Number(quote_draft?.labor_cost_cents||0),labor_cost_label:money(quote_draft?.labor_cost_cents||0),pickup_shipping_cents:Number(quote_draft?.pickup_shipping_cents||0),pickup_shipping_label:money(quote_draft?.pickup_shipping_cents||0),tax_estimate_cents:Number(quote_draft?.tax_estimate_cents||0),tax_estimate_label:money(quote_draft?.tax_estimate_cents||0),scope_summary:link.scope_summary||'',payment_summary:(()=>{try{return JSON.parse(link.payment_summary_json||'{}');}catch{return{};}})(),line_items:(quote_line_items||[]).map(row=>({line_type:row.line_type||'custom',line_label:row.line_label||'',quantity:Number(row.quantity||1),unit_amount_cents:Number(row.unit_amount_cents||0),unit_amount_label:money(row.unit_amount_cents||0),line_amount_cents:Number(row.line_amount_cents||0),line_amount_label:money(row.line_amount_cents||0),is_taxable:Number(row.is_taxable||0)===1})),payment_candidates:payment_candidates.map(row=>({candidate_type:row.candidate_type,amount_cents:row.currency==='CAD'?row.amount_cents:null,amount_label:row.currency==='CAD'&&Number.isSafeInteger(row.amount_cents)&&row.amount_cents>=0?money(row.amount_cents):'Requires currency / amount review',due_date:row.due_date||'',description:row.description||'',candidate_status:row.candidate_status||'draft'})),batch_terms:batch_terms?{requested_quantity:batch_terms.requested_quantity,quote_quantity:Number(batch_terms.quote_quantity||1),unit_assumption_mode:batch_terms.unit_assumption_mode||'single_unit',setup_charge_cents:Number(batch_terms.setup_charge_cents||0),setup_charge_label:money(batch_terms.setup_charge_cents||0),prototype_sample_charge_cents:Number(batch_terms.prototype_sample_charge_cents||0),prototype_sample_charge_label:money(batch_terms.prototype_sample_charge_cents||0),packaging_choice:batch_terms.packaging_choice||'',packaging_charge_cents:Number(batch_terms.packaging_charge_cents||0),packaging_charge_label:money(batch_terms.packaging_charge_cents||0),personalization_scope:batch_terms.personalization_scope||'unknown',personalization_notes:batch_terms.personalization_notes||'',unit_assumption_note:batch_terms.unit_assumption_note||'',lead_time_min_days:batch_terms.lead_time_min_days,lead_time_max_days:batch_terms.lead_time_max_days,lead_time_assumption:batch_terms.lead_time_assumption||'',handoff_method:batch_terms.handoff_method||'tbd',handoff_notes:batch_terms.handoff_notes||'',corporate_event_context:batch_terms.corporate_event_context||'',production_cost_state:batch_terms.production_cost_state||'unknown',production_cost_note:batch_terms.production_cost_note||''}:null,quantity_tiers:(quantity_tiers||[]).map(row=>({tier_label:row.tier_label||'',min_quantity:Number(row.min_quantity||1),max_quantity:row.max_quantity==null?null:Number(row.max_quantity),unit_amount_cents:row.unit_amount_cents==null?null:Number(row.unit_amount_cents),unit_amount_label:row.unit_amount_cents==null?'Unknown':money(row.unit_amount_cents),is_selected:Number(row.is_selected||0)===1,assumption_note:row.assumption_note||''})),expires_at:effectiveExpiresAt||'',accepted_at:link.accepted_at||'',declined_at:link.declined_at||'',customer_response_note:link.customer_response_note||''}};
}

/* Build 798: exact version and commercial source snapshot, atomically guarded response.
   The SQL snapshot is internal only, never sent to the browser. */
export const quoteSnapshotSql=`SELECT json_array(
 s.custom_request_quote_share_link_id,s.version_number,s.share_status,s.quote_total_cents,s.scope_summary,s.payment_summary_json,s.expires_at,s.voided_at,s.expired_at,s.updated_at,s.title,s.customer_name,
 q.custom_request_quote_draft_id,q.quote_status,q.quote_total_cents,q.estimated_budget_cents,q.scope_notes,q.updated_at,q.material_cost_cents,q.labor_cost_cents,q.pickup_shipping_cents,q.tax_estimate_cents,
 (SELECT json_array(request_key,request_type,product_interest,deadline_date,status) FROM custom_requests WHERE custom_request_id=s.custom_request_id),
 (SELECT json_group_array(json_array(line_id,line_label,line_type,quantity,unit_amount_cents,line_amount_cents,is_taxable,line_status,sort_order)) FROM (SELECT custom_request_quote_line_item_id line_id,line_label,line_type,quantity,unit_amount_cents,line_amount_cents,is_taxable,line_status,sort_order FROM custom_request_quote_line_items WHERE quote_draft_id=q.custom_request_quote_draft_id AND custom_request_id=s.custom_request_id ORDER BY custom_request_quote_line_item_id LIMIT 201)),
 (SELECT json_group_array(json_array(candidate_id,candidate_type,amount_cents,currency,due_date,description,candidate_status,source_payload_json)) FROM (SELECT custom_request_payment_candidate_id candidate_id,candidate_type,amount_cents,currency,due_date,description,candidate_status,source_payload_json FROM custom_request_payment_candidates WHERE quote_draft_id=q.custom_request_quote_draft_id AND custom_request_id=s.custom_request_id ORDER BY custom_request_payment_candidate_id LIMIT 51)),
 (SELECT MAX(custom_request_quote_revision_id) FROM custom_request_quote_revisions WHERE custom_request_id=s.custom_request_id),
 (SELECT MAX(custom_request_quote_share_link_id) FROM custom_request_quote_share_links WHERE custom_request_id=s.custom_request_id),
 (SELECT json_group_array(json_array(custom_request_quote_batch_terms_id,expires_at,updated_at,requested_quantity,quote_quantity,unit_assumption_mode,setup_charge_cents,prototype_sample_charge_cents,packaging_choice,packaging_charge_cents,personalization_scope,personalization_notes,unit_assumption_note,lead_time_min_days,lead_time_max_days,lead_time_assumption,handoff_method,handoff_notes,corporate_event_context,production_cost_state,production_cost_note)) FROM custom_request_quote_batch_terms WHERE quote_draft_id=q.custom_request_quote_draft_id),
 (SELECT json_group_array(json_array(tier_id,tier_label,min_quantity,max_quantity,unit_amount_cents,is_selected,assumption_note,sort_order)) FROM (SELECT t.custom_request_quote_quantity_tier_id tier_id,t.tier_label,t.min_quantity,t.max_quantity,t.unit_amount_cents,t.is_selected,t.assumption_note,t.sort_order FROM custom_request_quote_quantity_tiers t JOIN custom_request_quote_batch_terms b ON b.custom_request_quote_batch_terms_id=t.custom_request_quote_batch_terms_id WHERE b.quote_draft_id=q.custom_request_quote_draft_id ORDER BY t.custom_request_quote_quantity_tier_id LIMIT 101))
 ) AS snapshot FROM custom_request_quote_share_links s JOIN custom_request_quote_drafts q ON q.custom_request_quote_draft_id=s.quote_draft_id AND q.custom_request_id=s.custom_request_id
 WHERE s.custom_request_quote_share_link_id=? AND NOT EXISTS(SELECT 1 FROM custom_request_quote_share_links newer WHERE newer.custom_request_id=s.custom_request_id AND newer.custom_request_quote_share_link_id>s.custom_request_quote_share_link_id)`;
export function expiryOf(loaded){
 const values=[loaded.link.expires_at,loaded.batch_terms?.expires_at].filter(v=>v!=null&&v!=='');
 if(values.some(v=>!Number.isFinite(Date.parse(v))))return null;
 return values.length?new Date(Math.min(...values.map(v=>Date.parse(v)))).toISOString():'';
}
export function depositPlan(loaded){
 const total=loaded.link.quote_total_cents,rows=loaded.payment_candidates.filter(r=>r.candidate_type==='deposit');
 const c=rows[0];let source=null;try{source=JSON.parse(c?.source_payload_json||'null');}catch{}
 const valid=Number.isSafeInteger(total)&&total>0&&rows.length===1&&c.currency==='CAD'&&c.candidate_status==='draft'&&Number.isSafeInteger(c.amount_cents)&&c.amount_cents>0&&c.amount_cents<=total&&source?.quoted_total_cents===total;
 return {state:valid?'PLANNED_REVIEW_ONLY':'OWNER_REVIEW_REQUIRED',deposit_cents:valid?c.amount_cents:null,remaining_planned_cents:valid?total-c.amount_cents:null,deposit_label:valid?money(c.amount_cents):'Requires review',remaining_label:valid?money(total-c.amount_cents):'Requires review',charged:false};
}
const snapshot=async(db,id)=>(await db.prepare(quoteSnapshotSql).bind(id).first())?.snapshot??null;
async function versioned(db,token){
 const first=await db.prepare('SELECT custom_request_quote_share_link_id FROM custom_request_quote_share_links WHERE share_token=? LIMIT 1').bind(token).first();
 if(!first)return null;const id=first.custom_request_quote_share_link_id,before=await snapshot(db,id);if(!before)return null;
 const loaded=await loadQuote(db,token);if(!loaded||await snapshot(db,id)!==before)return null;
 if(!['active','viewed'].includes(loaded.link.share_status)){return {loaded,shown:{ok:true,quote:{share_status:loaded.link.share_status,version_number:loaded.link.version_number,title:loaded.link.title||'Commission quote'}},before,revision:null,id};}
 if(!Number.isSafeInteger(loaded.link.version_number)||loaded.link.version_number<1||!Number.isSafeInteger(loaded.link.quote_total_cents)||loaded.link.quote_total_cents<0||loaded.link.quote_total_cents!==loaded.quote_draft.quote_total_cents)return null;
 // The exact displayed commercial content is part of the response fingerprint.
 const shown=publicPayload(loaded),bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([before,shown.quote])));
 const revision=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 return {loaded,shown,before,revision,id};
}
export const quoteResponseSql=`UPDATE custom_request_quote_share_links SET share_status=?,accepted_at=CASE WHEN ?='accepted' THEN CURRENT_TIMESTAMP ELSE accepted_at END,declined_at=CASE WHEN ?='declined' THEN CURRENT_TIMESTAMP ELSE declined_at END,customer_response_note=?,lifecycle_note=?,updated_at=CURRENT_TIMESTAMP
 WHERE custom_request_quote_share_link_id=? AND share_status IN ('active','viewed') AND voided_at IS NULL AND expired_at IS NULL AND (expires_at IS NULL OR expires_at='' OR julianday(expires_at)>julianday('now')) AND NOT EXISTS(SELECT 1 FROM custom_request_quote_batch_terms b WHERE b.quote_draft_id=custom_request_quote_share_links.quote_draft_id AND b.expires_at IS NOT NULL AND b.expires_at<>'' AND (julianday(b.expires_at) IS NULL OR julianday(b.expires_at)<=julianday('now'))) AND (`+quoteSnapshotSql+`)=?`;
export async function onRequestGet(context){
 const db=context.env.DB||context.env.DD_DB;if(!db)return json({ok:false,error:'Database binding is not configured.'},500);
 const token=clean(new URL(context.request.url).searchParams.get('token'),160);if(!token)return json({ok:false,error:'Missing quote token.'},400);
 try{if(!(await hasCustomRequestQuoteSchema(db)))return json({ok:false,error:'custom_request_quote_schema_unavailable'},503);
 const v=await versioned(db,token);return v?json({...v.shown,revision:v.revision}):json({ok:false,error:'Quote not available or superseded. Please request the current quote.'},404);
 }catch{return json({ok:false,error:'Quote source temporarily unavailable.'},503);}
}
export async function onRequestPost(context){
 const db=context.env.DB||context.env.DD_DB;if(!db)return json({ok:false,error:'Database binding is not configured.'},500);
 if(context.request.headers.get('Origin')!==new URL(context.request.url).origin)return json({ok:false,error:'Same-origin quote response required.'},403);
 let body;try{body=await context.request.json();}catch{return json({ok:false,error:'Valid response required.'},400);}
 const token=clean(body?.token,160),action=clean(body?.action,40),note=clean(body?.customer_response_note,1200);
 if(!token||!['accept','decline','request_change'].includes(action)||!/^[a-f0-9]{64}$/.test(body?.revision||'')||(action==='request_change'&&note.length<5))return json({ok:false,error:'Reload the current quote and choose a response. Describe requested changes.'},400);
 try{
 if(!(await hasCustomRequestQuoteSchema(db)))return json({ok:false,error:'custom_request_quote_schema_unavailable'},503);
 const v=await versioned(db,token);
 if(!v||v.revision!==body.revision||!['active','viewed'].includes(v.shown.quote.share_status))return json({ok:false,error:'Quote changed, expired or was already answered. Reload before responding.'},409);
 const {link}=v.loaded,status=action==='accept'?'accepted':action==='decline'?'declined':'change_requested',marker=[link.lifecycle_note,'BUILD798:'+crypto.randomUUID()].filter(Boolean).join('\n');
 const guard=' EXISTS(SELECT 1 FROM custom_request_quote_share_links WHERE custom_request_quote_share_link_id=? AND lifecycle_note=?)';
 const qid=link.quote_draft_id,rid=link.custom_request_id,plan=depositPlan(v.loaded),total=link.quote_total_cents;
 const receipt=JSON.stringify({share_link_id:v.id,version_number:link.version_number,source_revision:v.revision,quote_total_cents:total,deposit_plan:plan,scope_summary:v.shown.quote.scope_summary,line_items:v.shown.quote.line_items,batch_terms:v.shown.quote.batch_terms,quantity_tiers:v.shown.quote.quantity_tiers,customer_response_note:note});
 const statements=[
 db.prepare(quoteResponseSql).bind(status,status,status,note||null,marker,v.id,v.id,v.before),
 db.prepare(`INSERT INTO custom_request_quote_revisions(custom_request_id,quote_draft_id,revision_type,revision_status,revision_notes,snapshot_json,created_at) SELECT ?,?,?, 'open',?,?,CURRENT_TIMESTAMP WHERE`+guard).bind(rid,qid,action==='accept'?'quote_accepted':action==='decline'?'customer_declined':'customer_change_requested',note||null,receipt,v.id,marker),
 db.prepare('UPDATE custom_requests SET status=?,updated_at=CURRENT_TIMESTAMP WHERE custom_request_id=? AND'+guard).bind(status==='change_requested'?'reviewing':status,rid,v.id,marker),
 db.prepare('UPDATE custom_request_quote_drafts SET quote_status=?,updated_at=CURRENT_TIMESTAMP WHERE custom_request_quote_draft_id=? AND custom_request_id=? AND'+guard).bind(status==='change_requested'?'draft':status,qid,rid,v.id,marker)
 ];
 if(action==='accept'){
 const tax=v.loaded.quote_draft.tax_estimate_cents,shipping=v.loaded.quote_draft.pickup_shipping_cents;
 if(Number.isSafeInteger(tax)&&tax>=0&&Number.isSafeInteger(shipping)&&shipping>=0&&tax+shipping<=total){
 if(plan.state==='PLANNED_REVIEW_ONLY')statements.push(db.prepare(`INSERT INTO custom_request_payment_request_drafts(custom_request_id,quote_draft_id,share_link_id,payment_request_key,payment_request_status,request_type,amount_cents,tax_cents,currency,customer_name,customer_email,review_notes,source_payload_json,created_at,updated_at)
 SELECT ?,?,?,?,'review_needed','deposit',?,?,'CAD',?,?,?, ?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP WHERE`+guard+` AND NOT EXISTS(SELECT 1 FROM custom_request_payment_request_drafts WHERE custom_request_id=?) AND NOT EXISTS(SELECT 1 FROM custom_request_payment_links WHERE custom_request_id=?)`).bind(rid,qid,v.id,key('payreq'),plan.deposit_cents,Math.round(tax*plan.deposit_cents/total),link.customer_name,link.customer_email,'Review version-bound deposit; no payment initiated.',receipt,v.id,marker,rid,rid));
 statements.push(db.prepare(`INSERT INTO custom_request_order_drafts(custom_request_id,quote_draft_id,share_link_id,order_draft_key,order_draft_status,customer_name,customer_email,subtotal_cents,shipping_cents,tax_cents,total_cents,currency,fulfillment_notes,source_payload_json,created_at,updated_at)
 SELECT ?,?,?,?,'review_needed',?,?,?,?,?,?,'CAD',?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP WHERE`+guard+` AND NOT EXISTS(SELECT 1 FROM custom_request_order_drafts WHERE custom_request_id=?)`).bind(rid,qid,v.id,key('orderdraft'),link.customer_name,link.customer_email,total-tax-shipping,shipping,tax,total,'Review version-bound scope, tax and handoff before creating a real order.',receipt,v.id,marker,rid));
 }
 }
 const results=await db.batch(statements);
 if(results?.[0]?.meta?.changes!==1)return json({ok:false,error:'Quote changed or was already answered. Reload before responding.'},409);
 if(results?.[1]?.meta?.changes!==1)return json({ok:false,error:'Response receipt not confirmed. Reload before retrying.'},503);
 const current=await versioned(db,token);
 return json({ok:true,message:action==='request_change'?'Change request recorded for review; no revised price or payment approved.':action==='accept'?'Quote acceptance recorded. We will review any deposit or order draft before payment.':'Quote declined.',quote:current?.shown.quote||{...v.shown.quote,share_status:status},revision:current?.revision||null});
 }catch{return json({ok:false,error:'Response could not be confirmed. Reload before retrying.'},503);}
}
