import {checkoutLines} from '../functions/api/_lib/checkoutLines.js';
const prefix='site.admin.printing.v1.';
const id=n=>Number.isSafeInteger(n)&&n>0;
const cents=n=>Number.isSafeInteger(n)&&n>=0;
const keys=(o,k)=>o&&Object.keys(o).sort().join(' ')===k;
const types=['shirt','sweatshirt','canvas','mug','hoodie','hat','tumbler','poster','sticker','decal','tile','gift'];
const day=86400000;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const scope=s=>typeof s==='string'&&/^[a-z0-9-]{1,48}\.[a-z0-9-]{1,48}\.[a-z]+$/.test(s)&&types.includes(s.split('.')[2]);
const fresh=(t,now)=>Number.isSafeInteger(t)&&t<=now&&now-t<day;
async function read(db,key){
 const row=await db.prepare('SELECT setting_value,is_public FROM app_settings WHERE setting_key=?').bind(prefix+key).first();
 if(!row)return null;
 if(row.is_public!==0||typeof row.setting_value!=='string')throw Error('PRIVATE_ONLY');
 return JSON.parse(row.setting_value);
}
function orderFacts(o){
 return {currency:o.currency,fulfillment:o.fulfillment_type,subtotal:o.subtotal_cents,shipping:o.shipping_cents,tax:o.tax_cents,credit:o.discount_cents,total:o.total_cents};
}
function lineFacts(i){
 return {line:i.order_item_id,product:i.product_id,sku:i.sku,units:i.quantity,price:i.unit_price_cents,subtotal:i.line_subtotal_cents,
  shippingRequired:Number(i.requires_shipping)===1};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function native(db,orderId){
 const order=await db.prepare(`SELECT order_id,order_status,payment_status,currency,fulfillment_type,subtotal_cents,shipping_cents,tax_cents,COALESCE(discount_cents,0) AS discount_cents,total_cents,
 (SELECT new_status FROM order_status_history h WHERE h.order_id=o.order_id ORDER BY h.created_at DESC,h.history_id DESC LIMIT 1) AS latest_history_status
 FROM orders o WHERE order_id=?`).bind(orderId).first();
 if(!order||order.order_id!==orderId||order.order_status!=='pending'||order.payment_status!=='pending'||
   order.latest_history_status!==order.order_status||order.currency!=='CAD')return null;
 const {results:items}=await db.prepare(`SELECT order_item_id,product_id,sku,quantity,unit_price_cents,line_subtotal_cents,requires_shipping
 FROM order_items WHERE order_id=? ORDER BY order_item_id LIMIT 101`).bind(orderId).all();
 if(!items?.length||items.length>100||!checkoutLines(order,items)||items.some(i=>!id(i.order_item_id)||
   i.line_subtotal_cents!==i.quantity*i.unit_price_cents||![0,1].includes(Number(i.requires_shipping))))return null;
 if(new Set(items.map(i=>i.order_item_id)).size!==items.length)return null;
 return {order:orderFacts(order),lines:items.map(lineFacts)};
}
async function reconcile(db,native,plans,now){
 if(!Array.isArray(plans)||plans.length!==native.lines.length)return null;
 let shipping=0;
 const seen=new Set(),used=new Map();
 const lines=[];
 for(const plan of plans){
  if(!keys(plan,'delivery line route shipping source')||!id(plan.line)||seen.has(plan.line)||!cents(plan.shipping)||
    !['native','workshop'].includes(plan.route))return null;
  seen.add(plan.line);
  const line=native.lines.find(i=>i.line===plan.line);
  if(!line||(!line.shippingRequired&&(plan.shipping!==0||plan.delivery!==''))||
    (line.shippingRequired&&(!date(plan.delivery)||Date.parse(plan.delivery)<Date.parse(new Date(now).toISOString().slice(0,10))||
      Date.parse(plan.delivery)>now+366*day)))return null;
  shipping+=plan.shipping;
  if(!Number.isSafeInteger(shipping)||shipping>native.order.shipping)return null;
  let evidence=null;
  if(plan.route==='native'){
   if(plan.source!=='')return null;
  }else{
   if(!line.shippingRequired||!scope(plan.source))return null;
   const match=await read(db,'match.'+plan.source),proof=await read(db,'proof.'+plan.source),rights=await read(db,'rights.'+plan.source);
   const type=plan.source.split('.')[2],capacity=await read(db,'capacity.'+type);
   if(!match||!proof||match.dispatchAllowed!==false||proof.dispatchAllowed!==false||match.route!=='workshop'||proof.route!=='workshop'||
      [match.design,match.revision,match.type].join('.')!==plan.source||[proof.design,proof.revision,proof.type].join('.')!==plan.source||
      match.product!==line.product||match.sku!==line.sku||match.price!==line.price||match.units!==line.units||
      proof.price!==line.price||proof.plan?.qty!==line.units||proof.plan?.shippingPaid!==plan.shipping||
      match.reviewedAt!==proof.at||match.print!==proof.plan?.image||proof.status!=='REVIEW_ONLY'||proof.holds?.length!==0||!fresh(proof.at,now)||
      !rights?.history?.length||rights.history.at(-1)?.mode!=='approve'||!capacity?.available||
      !id(capacity.units)||capacity.version!==proof.capacityRevision||!Number.isSafeInteger(capacity.version))return null;
   const product=await db.prepare('SELECT product_id,sku,price_cents FROM products WHERE product_id=?').bind(line.product).first();
   if(!product||product.product_id!==line.product||product.sku!==line.sku||product.price_cents!==line.price)return null;
   const qty=(used.get(type)||0)+line.units;used.set(type,qty);
   if(qty>capacity.units)return null;
   evidence={proofAt:proof.at,rightsVersion:rights.history.length,capacityVersion:capacity.version};
  }
  lines.push({...line,route:plan.route,source:plan.source,delivery:plan.delivery,shipping:plan.shipping,evidence});
 }
 if(shipping!==native.order.shipping)return null;
 return lines.sort((a,b)=>a.line-b.line);
}
// Amend a recorded plan only before a remote handoff or any settled/uncertain payment.
async function paymentClear(db,orderId){
 const row=await db.prepare(`SELECT payment_id FROM payments WHERE order_id=? AND (
  paid_at IS NOT NULL OR NULLIF(provider_payment_id,'') IS NOT NULL OR NULLIF(provider_order_id,'') IS NOT NULL
  OR lower(trim(coalesce(payment_status,''))) NOT IN ('failed','cancelled','canceled','voided','expired','pending')) LIMIT 1`).bind(orderId).first();
 return !row;
}
const facts=lines=>lines.map(({line,product,sku,units,price,subtotal,shippingRequired})=>({line,product,sku,units,price,subtotal,shippingRequired}));
const summary=record=>({order:record.order,lines:record.lines,expires:record.expires,version:record.version??0,
 amendment:record.amendment?{state:record.amendment.state,lines:record.amendment.lines,at:record.amendment.at}:null});
// Optional operator-created plan. It cannot establish a public price, make a promise,
// reserve inventory, authorize a supplier or initiate payment. Existing native orders are unchanged.
export async function commitment({db,actor,input,reply,write}){
 const {orderId,mode,plans,version}=input;
 const bad=(error,status=409)=>reply({error},status);
 if(!id(orderId)||!['read','review','record','amend','approve','hold'].includes(mode)||
    !keys(input,mode==='read'?'action mode orderId':['approve','hold'].includes(mode)?'action mode orderId version':mode==='amend'?'action mode orderId plans version':'action mode orderId plans'))return bad('INPUT',400);
 const key='commitment.'+orderId;
 const prior=await read(db,key);
 const current=await native(db,orderId);
 if(!current)return bad('PENDING_ORDER_REQUIRED');
 if(mode==='read')return reply({...current,record:prior?{...summary(prior),independent:!!prior.amendment&&prior.amendment.actor!==actor}:null,routingApproved:false});
 const now=Date.now();
 if(['amend','approve','hold'].includes(mode)){
  if(!prior||version!==(prior.version??0)||!Number.isSafeInteger(version)||version<0||version>=30||
   !same(current.order,prior.order)||!same(current.lines,facts(prior.lines))||!await paymentClear(db,orderId))return bad('AMEND_REVIEW');
  if(mode==='amend'){
   if(prior.amendment?.state==='proposed'||(prior.history?.length||0)+(prior.amendment?1:0)>=10)return bad('AMEND_REVIEW');
   const lines=await reconcile(db,current,plans,now);
   if(!lines)return bad('PLAN_REVIEW');
   const history=[...(prior.history||[])];
   if(prior.amendment)history.push(prior.amendment);
   const next={...prior,version:version+1,history,amendment:{state:'proposed',lines,actor,at:now}};
   if(!await write(db,key,next,actor,prior))return bad('RECHECK');
   return reply({record:summary(next),routingApproved:false});
  }
  const a=prior.amendment;
  if(a?.state!=='proposed'||(mode==='approve'&&a.actor===actor))return bad('AMEND_REVIEW');
  let next;
  if(mode==='approve'){
   if(!fresh(a.at,now))return bad('PLAN_EXPIRED');
   const planned=a.lines.map(({line,route,source,delivery,shipping})=>({line,route,source,delivery,shipping}));
   const actual=await reconcile(db,current,planned,now);
   if(!actual||!same(actual,a.lines))return bad('AMEND_REVIEW');
   next={...prior,lines:actual,actor,at:now,expires:now+day,version:version+1,amendment:null,
    history:[...(prior.history||[]),{state:'approved',proposal:a,previous:{lines:prior.lines,at:prior.at,actor:prior.actor},actor,at:now}]};
  }else next={...prior,version:version+1,amendment:{...a,state:'held',reviewer:actor,reviewedAt:now}};
  if(!await write(db,key,next,actor,prior))return bad('RECHECK');
  return reply({record:summary(next),routingApproved:false});
 }
 const lines=await reconcile(db,current,plans,now);
 if(!lines)return bad('PLAN_REVIEW');
 if(prior?.amendment)return bad('AMEND_REVIEW');
 if(prior&&!same([prior.order,prior.lines],[current.order,lines]))return bad('PLAN_CONFLICT');
 if(prior&&!fresh(prior.at,now))return bad('PLAN_EXPIRED');
 const record=prior||{orderId,order:current.order,lines,at:now,expires:now+day,actor,dispatchAllowed:false};
 if(mode==='record'&&!prior&&!await write(db,key,record,actor,null))return bad('RECHECK');
 return reply({order:record.order,lines:record.lines,expires:record.expires,recorded:!!prior||mode==='record',routingApproved:false,stockReserved:false});
}
export async function verifyCommitment(db,orderId,now=Date.now()){
 const prior=await read(db,'commitment.'+orderId);
 if(!prior)return true;
 if(prior.amendment||prior.orderId!==orderId||prior.dispatchAllowed!==false||!fresh(prior.at,now)||prior.expires!==prior.at+day)return false;
 const current=await native(db,orderId);
 if(!current||!same(current.order,prior.order)||!Array.isArray(prior.lines))return false;
 const plans=prior.lines.map(({line,route,source,delivery,shipping})=>({line,route,source,delivery,shipping}));
 const actual=await reconcile(db,current,plans,now);
 return !!actual&&same(actual,prior.lines);
}
