// One read-only, bounded review of the selected products before any future supplier creation.
// No upload ID, product-create payload, external request, money movement, publication or order.
import {archiveEvidence} from './pod-vault.mjs';
import {areaEvidence} from './pod-areas.mjs';
const id=n=>Number.isSafeInteger(n)&&n>0;
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fresh=(at,now)=>Number.isSafeInteger(at)&&at<=now&&now-at<86400000;
const key=/^printify\/([1-9]\d{0,15})\/([1-9]\d{0,15})\/([1-9]\d{0,15})\/([1-9]\d{0,15})$/;
export async function creationReview({db,input,reply,read,write,actor,types,exact,context}){
 const {design,revision,selected}=input;
 const record=input.mode==='supplierIntent';
 if(!['supplierPacket','supplierIntent'].includes(input.mode)||!exact(input,'action design mode revision selected')||!Array.isArray(selected)||!selected.length||selected.length>4||
  !selected.every(t=>types.includes(t))||new Set(selected).size!==selected.length)return reply({error:'INPUT'},400);
 const records=[],now=Date.now();
 for(const type of selected){
  const suffix=design+'.'+revision+'.'+type,holds=[],intentKey='supplierIntent.'+suffix;
  const prior=await read(db,intentKey);
  const draft=await read(db,'draft.'+suffix),proof=await read(db,'proof.'+suffix),match=await read(db,'match.'+suffix),rights=await read(db,'rights.'+suffix);
  const o=draft?.options,variant=typeof o?.variant==='string'?key.exec(o.variant):null;
  const validDraft=draft?.design===design&&draft?.revision===revision&&o?.type===type&&draft.published===false&&draft.dispatchAllowed===false&&o.route==='printify'&&id(draft.variantRevision)&&id(draft.at)&&draft.at<=now&&variant&&variant.slice(1).map(Number).every(id);
  if(!validDraft){records.push({type,holds:['Private Printify draft required'],intent:record||prior?'HELD':'NONE',reviewOnly:true});continue}
  const catalog=await read(db,'catalogue.'+o.variant);
  if(catalog?.row?.key!==o.variant||catalog.row.status!=='STAGED'||catalog.row.revision!==draft.variantRevision||!fresh(catalog.row.observedAt,now))holds.push('Current exact supplier catalogue revision required');
  if(catalog?.shipping?.country!=='CA'||!['CAD','USD'].includes(catalog.shipping.currency)||![catalog.shipping.first,catalog.shipping.additional].every(n=>Number.isSafeInteger(n)&&n>=0))holds.push('Canadian shipping evidence missing');
  const validProof=proof?.design===design&&proof.revision===revision&&proof.type===type&&proof.draftAt===draft.at&&proof.variant===o.variant&&
    proof.variantRevision===draft.variantRevision&&proof.at>=draft.at&&proof.route==='printify'&&proof.dispatchAllowed===false&&proof.published===false&&fresh(proof.at,now)&&
    id(o.price)&&id(o.cost)&&o.price>o.cost&&Number.isSafeInteger(o.x)&&Number.isSafeInteger(o.y)&&hash(proof.plan?.image)&&proof.area===o.area&&proof.x===o.x&&proof.y===o.y&&proof.price===o.price&&proof.cost===o.cost&&
    areaEvidence(catalog,proof)&&Number.isSafeInteger(proof.plan.width)&&proof.plan.width>0&&Number.isSafeInteger(proof.plan.height)&&proof.plan.height>0&&
    o.x>=0&&o.y>=0&&o.x+proof.plan.width<=proof.plan.templateW&&o.y+proof.plan.height<=proof.plan.templateH;
  if(!validProof)holds.push('Current exact print placement review required');
  if(!Number.isSafeInteger(proof?.profit)||proof.profit<0||proof.gap!==0||!Array.isArray(proof?.holds)||proof.holds.some(h=>h!=='Verify supplier quote, FX and delivery promise'))holds.push('Resolve saved artwork or cost review holds');
  const validMatch=match?.design===design&&match.revision===revision&&match.type===type&&match.route==='printify'&&match.variant===o.variant&&
   match.variantRevision===draft.variantRevision&&match.dispatchAllowed===false&&match.reviewedAt===proof?.at&&id(match.at)&&match.at>=proof?.at&&match.at<=now&&id(match.product)&&id(match.actor)&&typeof match.sku==='string'&&match.sku.length>0&&
   match.price===o.price&&hash(match.original)&&match.print===proof?.plan?.image;
  if(!validMatch)holds.push('Exact native product and artwork match required');
  else{
   const p=await db.prepare('SELECT product_id,sku,price_cents FROM products WHERE product_id=?').bind(match.product).first();
   if(p?.product_id!==match.product||p.sku!==match.sku||p.price_cents!==match.price)holds.push('Native product price or SKU changed');
  }
  if(!validMatch||!Array.isArray(rights?.history)||rights.history.at(-1)?.mode!=='approve'||!id(rights.history.at(-1)?.actor)||
   rights.history.at(-1).actor===match.actor||!Number.isSafeInteger(rights.history.at(-1).at)||rights.history.at(-1).at<match.at||rights.history.at(-1).at>now)holds.push('Independent private artwork rights review required');
  const [shopId,blueprintId,providerId,variantId]=variant.slice(1).map(Number);
  if(!context?.readEnabled||String(shopId)!==String(context.shopId||''))holds.push('Configured exact supplier shop is not verified for this review');
  if(validMatch&&!await archiveEvidence(context?.bucket,suffix,match,rights?.history?.at(-1)))holds.push('Current private archive checksum or independent uploader evidence unavailable');
  const out={type,shopId,blueprintId,providerId,variantId,revision:draft.variantRevision,priceCadCents:o.price,
   area:validProof?proof.areaProof:null,nativeProductId:validMatch?match.product:null,holds,reviewOnly:true};
  out.intent=record||prior?'HELD':'NONE';
  if(!holds.length&&(record||prior)){
    const evidence={design,revision,type,variant:o.variant,draftAt:draft.at,options:o,variantRevision:draft.variantRevision,
      proofAt:proof.at,plan:proof.plan,area:proof.areaProof,match,approval:rights.history.at(-1),shipping:catalog.shipping};
    const data=new TextEncoder().encode(JSON.stringify(evidence));
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
    const same=prior?.design===design&&prior?.revision===revision&&prior?.type===type&&prior?.digest===digest&&prior?.status==='PRIVATE_REVIEW'&&prior?.dispatchAllowed===false&&prior?.published===false&&id(prior.actor)&&id(prior.at)&&prior.at<=now;
    if(prior)out.intent=same?(record?'EXISTS':'CURRENT'):'CONFLICT';
    else if(record)out.intent=await write(db,intentKey,{design,revision,type,digest,status:'PRIVATE_REVIEW',actor,at:now,dispatchAllowed:false,published:false},actor,null)?'RECORDED':'RECHECK';
  }
  records.push(out);
 }
 return reply({records,reviewOnly:true,uploadRequired:true,providerWriteEnabled:false,published:false,routingApproved:false});
}
