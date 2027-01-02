import {areaEvidence} from './pod-areas.mjs';
import {checkNativeOrder} from './pod-order-check.mjs';
import {quote} from '../public/js/pod-review.js';
const id=n=>Number.isSafeInteger(n)&&n>0;
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000000;
const keys=(o,k)=>o&&Object.keys(o).sort().join(' ')===k;
const scope=s=>typeof s==='string'&&/^[a-z0-9-]{1,48}\.[a-z0-9-]{1,48}\.[a-z]+$/.test(s);
const fresh=(stamp,now)=>Number.isSafeInteger(stamp)&&stamp<=now&&now-stamp<86400000;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// D1 CURRENT_TIMESTAMP is UTC; ISO timestamps need an explicit timezone.
function paidTime(value,now){
 if(typeof value!=='string'||value.length>64)return false;
 const m=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
 if(!m||(!m[4]&&value.includes('T')))return false;
 const local=m[1]+'T'+m[2]+(m[3]||'')+'Z';
 const wall=Date.parse(local);
 if(!Number.isFinite(wall)||new Date(wall).toISOString().slice(0,19)!==local.slice(0,19))return false;
 const timestamp=Date.parse(m[1]+'T'+m[2]+(m[3]||'')+(m[4]||'Z'));
 return Number.isFinite(timestamp)&&timestamp<=now;
}
// Native receipt reconciliation, not confirmation of provider bank settlement.
async function paymentEvidence(db,orderId,amount,now){
 const {results}=await db.prepare(`SELECT payment_id,payment_status,amount_cents,currency,paid_at
  FROM payments WHERE order_id=? ORDER BY payment_id LIMIT 21`).bind(orderId).all();
 if(!Array.isArray(results)||!results.length||results.length>20)return null;
 let paid=0;
 const seen=new Set(),evidence=[];
 for(const row of results){
  if(!id(row.payment_id)||seen.has(row.payment_id)||!money(row.amount_cents)||row.currency!=='CAD')return null;
  seen.add(row.payment_id);
  const status=String(row.payment_status??'').trim().toLowerCase();
  if(['paid','captured','completed','succeeded'].includes(status)){
   if(!row.amount_cents||!paidTime(row.paid_at,now))return null;
   paid+=row.amount_cents;
   evidence.push([row.payment_id,status,row.amount_cents,row.paid_at]);
  }else if(!['failed','cancelled','canceled','voided','expired'].includes(status)||row.paid_at)return null;
  if(!money(paid))return null;
 }
 if(paid!==amount||!paid)return null;
 const bytes=new TextEncoder().encode(JSON.stringify(evidence));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
async function current(db,read,orderId,entries,budget,now){
 const report=await checkNativeOrder(db,{action:'orderCheck',orderId},x=>x);
 if(report.error||report.holds.length||!['paid','preparing'].includes(report.stage))return null;
 const native=await db.prepare('SELECT shipping_cents,tax_cents,total_cents FROM orders WHERE order_id=?').bind(orderId).first();
 if(!native||native.total_cents!==report.amount||![native.shipping_cents,native.tax_cents,native.total_cents].every(money))return null;
 const receiptFingerprint=await paymentEvidence(db,orderId,native.total_cents,now);
 if(!receiptFingerprint)return null;
 let total=0,shipping=0,tax=0;
 const seen=new Set(),lines=[];
 for(const entry of entries){
  if(!keys(entry,'fxAt fxMicros line quoteAt source supplierTax unitCost')||!id(entry.line)||seen.has(entry.line)||!scope(entry.source)||
   !fresh(entry.quoteAt,now)||!money(entry.unitCost)||!entry.unitCost||!money(entry.supplierTax)||
   !id(entry.fxMicros)||entry.fxMicros>10000000||!fresh(entry.fxAt,now))return null;
  seen.add(entry.line);
  const line=report.lines.find(l=>l.line===entry.line);
  const match=await read(db,'match.'+entry.source),proof=await read(db,'proof.'+entry.source),rights=await read(db,'rights.'+entry.source);
  if(!line||!match||!proof||match.dispatchAllowed!==false||proof.dispatchAllowed!==false||
   [match.design,match.revision,match.type].join('.')!==entry.source||[proof.design,proof.revision,proof.type].join('.')!==entry.source||
   match.route!=='printify'||proof.route!=='printify'||match.product!==line.product||match.units!==line.units||proof.plan?.qty!==line.units||
   !id(match.price)||match.price!==proof.price||match.print!==proof.plan?.image||match.reviewedAt!==proof.at||
   !fresh(proof.at,now)||!rights?.history?.length||rights.history.at(-1)?.mode!=='approve'||match.variant!==proof.variant||
   !/^printify(\/[1-9]\d{0,15}){4}$/.test(proof.variant))return null;
  const row=await db.prepare('SELECT sku,unit_price_cents,requires_shipping FROM order_items WHERE order_id=? AND order_item_id=?').bind(orderId,entry.line).first();
  if(!row||row.sku!==match.sku||row.unit_price_cents!==match.price||Number(row.requires_shipping)!==1)return null;
  const catalog=await read(db,'catalogue.'+proof.variant),rate=catalog?.shipping;
  if(!areaEvidence(catalog,proof)||catalog?.row?.status!=='STAGED'||catalog.row.key!==proof.variant||catalog.row.revision!==proof.variantRevision||
   match.variantRevision!==proof.variantRevision||!fresh(catalog.row.observedAt,now)||rate?.country!=='CA'||
   !['CAD','USD'].includes(rate.currency)||![rate.first,rate.additional].every(money)||
   (rate.currency==='CAD'&&entry.fxMicros!==1000000))return null;
  const freight=rate.first+rate.additional*(line.units-1);
  const spec={variant:proof.variant,designRevision:entry.source,quantity:line.units,productId:line.product,destination:'CA',retailCadCents:match.price};
  const q={...spec,key:proof.variant,revision:proof.variantRevision,quotedAt:entry.quoteAt,expiresAt:entry.quoteAt+86400000,
   currency:rate.currency,fxAt:entry.fxAt,fxSource:'operator-attested',cadMicrosPerUnit:entry.fxMicros,
   unitCost:entry.unitCost,shippingCost:freight,supplierTax:entry.supplierTax,
   shippingCollectedCad:proof.plan.shippingPaid,taxCollectedCad:proof.plan.tax,
   packagingCad:proof.plan.packaging,handlingCad:proof.plan.handling,feeBps:proof.plan.feeBps,fixedFeeCad:proof.plan.fixed,
   minimumMarginBps:proof.plan.margin,minimumProfitCad:proof.plan.minimum,settledSupplierFundsCad:budget};
  let economics;
  try{economics=quote(spec,catalog.row,q,now)}catch{return null}
  if(!economics.marginApproved||economics.dueCad!==proof.due||!money(economics.dueCad))return null;
  total+=economics.dueCad;shipping+=proof.plan.shippingPaid;tax+=proof.plan.tax;
  if(!money(total)||shipping>native.shipping_cents||tax>native.tax_cents)return null;
  lines.push({line:entry.line,product:line.product,units:line.units,source:entry.source,currency:rate.currency,
   dueCad:economics.dueCad,profitCad:economics.profit,proofAt:proof.at,rightsVersion:rights.history.length,variantRevision:proof.variantRevision});
 }
 return {total,shortfall:Math.max(0,total-budget),amount:native.total_cents,receiptFingerprint,lines:lines.sort((a,b)=>a.line-b.line)};
}
// Page through recorded funding summaries, without reading audit histories or performing supplier requests.
async function board(db,input,reply){
 const {after}=input;
 if(!keys(input,'action after mode')||typeof after!=='string'||(after!==''&&(!/^[1-9]\d{0,15}$/.test(after)||!id(Number(after)))))return reply({error:'INPUT'},400);
 const base='site.admin.printing.v1.funding.';
 const {results}=await db.prepare(`SELECT setting_key,json_extract(setting_value,'$.at') AS at,
  json_extract(setting_value,'$.budget') AS budget,json_extract(setting_value,'$.review.total') AS due,
  json_extract(setting_value,'$.review.shortfall') AS shortfall,
  json_extract(setting_value,'$.history[#-1].mode') AS state
  FROM app_settings WHERE is_public=0 AND setting_key>? AND setting_key<?
  ORDER BY setting_key LIMIT 5`).bind(base+after,base+'~').all();
 const records=[];
 for(const r of results.slice(0,4)){
  const suffix=r.setting_key.slice(base.length),orderId=Number(suffix),state=r.state??'proposed';
  if(!id(orderId)||suffix!==String(orderId)||!id(r.at)||![r.budget,r.due,r.shortfall].every(money)||
   r.shortfall!==Math.max(0,r.due-r.budget)||!['proposed','approve','hold'].includes(state))return reply({error:'FUNDING_REVIEW'},409);
  records.push({orderId,state,budget:r.budget,due:r.due,shortfall:r.shortfall,expired:!fresh(r.at,Date.now())});
 }
 return reply({records,next:results.length>4?String(records.at(-1).orderId):'',routingApproved:false,fundsReserved:false});
}
// A declared budget is an operator review, not a bank balance, debit, reservation or dispatch authorization.
export async function funding({db,actor,input,reply,read,write}){
 const {orderId,mode,entries,budget,version}=input;
 if(mode==='board')return board(db,input,reply);
 const bad=(error,status=409)=>reply({error},status);
 if(!id(orderId)||!['read','estimate','propose','replace','approve','hold'].includes(mode)||
   !keys(input,mode==='read'?'action mode orderId':['estimate','propose'].includes(mode)?'action budget entries mode orderId':mode==='replace'?'action budget entries mode orderId version':'action mode orderId version'))return bad('INPUT',400);
 const key='funding.'+orderId,prior=await read(db,key),now=Date.now();
 const shape=record=>({budget:record.budget,review:record.review,expires:record.at+86400000,
  version:(record.archive?.length||0)*101+record.history.length,revision:(record.archive?.length||0)+1,state:record.history.at(-1)?.mode||'proposed',independent:actor!==record.actor,
  dispatchAllowed:false,routingApproved:false,fundsReserved:false});
 if(['estimate','propose','replace'].includes(mode)){
  if(!money(budget)||!Array.isArray(entries)||!entries.length||entries.length>4)return bad('INPUT',400);
  if(mode==='propose'&&prior)return bad('ALREADY_PROPOSED');
  if(mode==='replace'&&(!prior||version!==(prior.archive?.length||0)*101+prior.history.length||prior.archive?.length>=10||
     (prior.history.at(-1)?.mode!=='hold'&&fresh(prior.at,now))))return bad('RELOAD');
  const review=await current(db,read,orderId,entries,budget,now);
  if(!review)return bad('FUNDING_REVIEW');
  if(mode==='estimate')return reply({budget,review,expires:now+86400000,preview:true,routingApproved:false,fundsReserved:false});
  if(review.shortfall)return bad('FUNDING_SHORTFALL');
  const archive=prior?[...(prior.archive||[]),{actor:prior.actor,at:prior.at,budget:prior.budget,entries:prior.entries,review:prior.review,history:prior.history}]:[];
  const record={actor,at:now,budget,entries,review,history:[],archive};
  if(!await write(db,key,record,actor,prior))return bad('RELOAD');
  return reply({...shape(record),current:true,saved:true});
 }
 if(!prior)return bad('PROPOSAL_REQUIRED');
 const review=await current(db,read,orderId,prior.entries,prior.budget,now);
 const currentReview=!!review&&same(review,prior.review)&&fresh(prior.at,now);
 if(mode==='read')return reply({...shape(prior),current:currentReview});
 if(!Number.isSafeInteger(version)||version!==(prior.archive?.length||0)*101+prior.history.length||prior.history.length>=100||(prior.history.length===99&&mode!=='hold'))return bad('RELOAD');
 if(mode==='approve'&&(!currentReview||prior.review.shortfall||prior.actor===actor))return bad('APPROVAL_REVIEW');
 if(prior.history.at(-1)?.mode===mode)return reply({...shape(prior),current:currentReview,duplicate:true});
 const next={...prior,history:[...prior.history,{actor,at:now,mode}]};
 if(!await write(db,key,next,actor,prior))return bad('RELOAD');
 return reply({...shape(next),current:currentReview,saved:true});
}
