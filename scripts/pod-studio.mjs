import {creationReview} from './pod-creation.mjs';
import {recordedArea,areaEvidence,printAreas} from './pod-areas.mjs';
import {reviewPrintifyReceipt} from './pod-webhook.mjs';
import {allocation} from './pod-allocation.mjs';
import {funding} from './pod-funding.mjs';
import {commitment} from './pod-commitment.mjs';
import {cases} from './pod-cases.mjs';
import {tracking} from './pod-tracking.mjs';
import {mapping} from './pod-mapping.mjs';
import {checkNativeOrder} from './pod-order-check.mjs';
import {stage} from '../public/js/pod-review.js';
const prefix='site.admin.printing.v1.';
const types=['shirt','sweatshirt','canvas','mug','hoodie','hat','tumbler','poster','sticker','decal','tile','gift'];
const slug=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(x);
const exact=(o,keys)=>o&&Object.keys(o).sort().join(' ')==keys;
const money=x=>x===null||Number.isSafeInteger(x)&&x>=0&&x<=100000000;
const label=x=>typeof x==='string'&&x.length<=60&&/^[\p{L}\p{N} .,'’"×/()-]*$/u.test(x);
async function read(db,key){
 const row=await db.prepare('SELECT setting_value,is_public FROM app_settings WHERE setting_key=?').bind(prefix+key).first();
 if(!row)return null;
 if(row.is_public!==0)throw Error('PRIVATE_ONLY');
 return JSON.parse(row.setting_value);
}
async function write(db,key,entry,actor,prior){
 const body=JSON.stringify(entry);
 const res=prior?await db.prepare('UPDATE app_settings SET setting_value=?,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE setting_key=? AND is_public=0 AND setting_value=?')
  .bind(body,actor,prefix+key,JSON.stringify(prior)).run():
 await db.prepare('INSERT INTO app_settings(setting_key,setting_value,is_public,updated_by_user_id,updated_at) VALUES(?,?,0,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO NOTHING').bind(prefix+key,body,actor).run();
 return res.meta?.changes===1;
}
// A single key per variant. Absence in a complete response holds only the requested variant.
export async function saveSelection(db,actor,snapshot,rates=new Map()){
 const results=[];
 for(const candidate of stage(snapshot,[],snapshot.observedAt)){
  const key='catalogue.'+candidate.key;
  try{
   const prior=await read(db,key);
   const row=stage({...snapshot,selected:[candidate.variantId]},prior?[prior.row]:[],snapshot.observedAt)[0];
   const history=[...(prior?.history||[])];
   const shipping=row.status==='STAGED'?rates.get(row.variantId)||null:null;
   const choice=snapshot.variants.find(v=>v.variantId===row.variantId);
   const areas=row.status==='STAGED'?printAreas((Array.isArray(choice?.areas)?choice.areas.map(p=>({position:p?.position,decoration_method:p?.decoration,width:p?.width,height:p?.height})):[])):[];
   if(prior&&row.revision===prior.row.revision){
    const changed=JSON.stringify(prior.shipping)!==JSON.stringify(shipping)||JSON.stringify(prior.areas||[])!==JSON.stringify(areas);
    if(row.observedAt===prior.row.observedAt){results.push(changed||JSON.stringify(row)!==JSON.stringify(prior.row)?{key:candidate.key,error:'REFRESH_CONFLICT'}:prior);continue;}
    if(changed)row.revision++;
   }
   if(row.revision!==prior?.row.revision)history.push({at:row.observedAt,actor,status:row.status,title:row.title,revision:row.revision,shipping,areas});
   const record={row,history:history.slice(-10),shipping,areas,currency:shipping?.currency||null,availability:row.status==='STAGED'?'LISTED_IN_STOCK':'HOLD',actor};
   results.push(await write(db,key,record,actor,prior)?record:{key:candidate.key,error:'REFRESH_CONFLICT'});
  }catch{results.push({key:candidate.key,error:'RECHECK'});}
 }
 return results;
}
function valid(item){
 return exact(item,'area colour cost mockup price route size type variant x y')&&
  (label(item.area)||typeof item.area==='string'&&/^[a-z0-9][a-z0-9_-]{0,59}$/.test(item.area))&&[item.colour,item.size,item.mockup].every(label)&&money(item.cost)&&money(item.price)&&
  [item.x,item.y].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000)&&
  (item.route==='workshop'?item.variant==='':item.route==='printify'&&typeof item.variant==='string'&&/^printify(\/[1-9]\d{0,15}){4}$/.test(item.variant));
}
export async function studio(db,actor,input,reply,context){
 const {action,design,revision,items}=input;
 if(action==='orderCheck')return checkNativeOrder(db,input,reply);
 if(action==='commitment'&&['allocationRead','allocate','releaseAllocation'].includes(input.mode))return allocation({db,actor,input,reply,read,write});
 if(action==='commitment')return commitment({db,actor,input,reply,write});
 if(action==='funding')return funding({db,actor,input,reply,read,write});
 if(action==='cases'||action==='caseReview')return cases({db,actor,input,reply,read,write,exact,prefix});
 if(action==='tracking'&&input.mode==='receipt')return reviewPrintifyReceipt({db,input,reply});
 if(action==='tracking')return tracking({db,actor,input,reply,read,write,exact});
 if(action==='capacity')return configure(db,actor,input,reply);
 if(action==='queue')return queue(db,input,reply);
 if(!slug(design)||!slug(revision))return reply({error:'DESIGN'},400);
 const group='draft.'+design+'.'+revision+'.';
 if(action==='mapping'&&['supplierPacket','supplierIntent'].includes(input.mode))return creationReview({db,input,reply,read,write,actor,types,exact,context});
 if(action==='mapping')return mapping({db,actor,input,reply,read,write,prefix,types,exact});
 if(['proof','estimate','inspect'].includes(action))return proofReview(db,actor,input,reply,group);
 if(action==='load'&&exact(input,'action design revision')){
  // Only the 12 exact keys in this revision. No wildcard scan of shared settings.
  const keys=types.map(type=>prefix+group+type);
  const marks=keys.map(()=>'?').join(',');
  const {results}=await db.prepare('SELECT setting_key,setting_value FROM app_settings WHERE is_public=0 AND setting_key IN ('+marks+') ORDER BY setting_key')
   .bind(...keys).all();
  const drafts=results.map(row=>{
   const entry=JSON.parse(row.setting_value);
   if(entry.design!==design||entry.revision!==revision||!types.includes(entry.options?.type)||
      row.setting_key!==prefix+group+entry.options.type)throw Error('INVALID_DRAFT');
   return entry;
  });
  return reply({drafts});
 }
 if(!exact(input,'action design items revision')||!['review','create'].includes(action)||!Array.isArray(items)||
    !items.length||items.length>types.length||items.some(i=>!types.includes(i?.type))||new Set(items.map(i=>i.type)).size!==items.length)
  return reply({error:'ITEMS'},400);
 const results=[];
 for(const item of items){
  const type=item.type,key=group+type;
  try{
   if(!valid(item)){results.push({type,status:'INVALID'});continue;}
   const options=Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]]));
   const prior=await read(db,key);
   if(prior){
    results.push({type,status:JSON.stringify(prior.options)===JSON.stringify(options)?'EXISTS':'CONFLICT'});
    continue;
   }
   const variant=item.variant?(await read(db,'catalogue.'+item.variant))?.row:null;
   if(item.variant&&(!variant||variant.status!=='STAGED'||variant.key!==item.variant||!(Date.now()-variant.observedAt>=0&&Date.now()-variant.observedAt<86400000))){
    results.push({type,status:'CHECK_VARIANT'});continue;
   }
   const holds=['Proof required'];
   if(!item.area.trim())holds.push('Print area missing');
   if(!item.price||!item.cost||item.price<=item.cost)holds.push('Review CAD estimates');
   if(item.variant)holds.push('Confirm availability and shipping');
   const entry={design,revision,options,actor,at:Date.now(),variantRevision:variant?.revision??null,holds,published:false,dispatchAllowed:false};
   const status=action==='review'?'READY':await write(db,key,entry,actor,null)?'CREATED':'RELOAD';
   results.push({type,status,holds});
  }catch{results.push({type,status:'RETRY'});}
 }
 return reply({results});
}

// Private planning receipts never authorize a supplier job, publication or a stock change.
const number=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function proofShape(p){
 return exact(p,'available capacity feeBps fixed funds handling height image margin minimum packaging qty shipping shippingPaid tax templateH templateW width')&&
  typeof p.image==='string'&&/^[0-9a-f]{64}$/.test(p.image)&&
  [p.templateW,p.templateH,p.width,p.height].every(n=>number(n,20000,1))&&p.width*p.height<=24000000&&
  number(p.qty,10000,1)&&number(p.capacity,1000000)&&typeof p.available==='boolean'&&
  [p.feeBps,p.margin].every(n=>number(n,10000))&&
  [p.shipping,p.shippingPaid,p.funds,p.tax,p.fixed,p.handling,p.packaging,p.minimum].every(n=>number(n,1000000000));
}
async function proofReview(db,actor,input,reply,group){
 const {action,type,design,revision,plan}=input;
 if(!types.includes(type)||!exact(input,action!=='inspect'?(action==='proof'&&'version' in input?'action design plan revision type version':'action design plan revision type'):'action design revision type')||
    (action!=='inspect'&&!proofShape(plan)))return reply({error:'PROOF_INPUT'},400);
 const draft=await read(db,group+type);
 if(!draft||draft.design!==design||draft.revision!==revision||draft.options?.type!==type||!valid(draft.options))
  return reply({error:'DRAFT_REQUIRED'},409);
 const key='proof.'+design+'.'+revision+'.'+type;
 const prior=await read(db,key);
 const o=draft.options,holds=[];
 let supplierArea=null;
 const policy=o.variant?null:await read(db,'capacity.'+type);
 if(policy){
  if(!policy.available)holds.push('Workshop paused by operator');
  if(prior&&prior.capacityRevision!==policy.version)holds.push('Workshop availability changed since review');
  if((plan?.qty??prior?.plan.qty)>policy.units)holds.push('Above shared workshop capacity');
 }
 if(o.variant){
  const current=await read(db,'catalogue.'+o.variant);
  const row=current?.row;
  const age=Date.now()-row?.observedAt;
  if(!row||row.key!==o.variant||row.status!=='STAGED'||row.revision!==draft.variantRevision||
     !(age>=0&&age<86400000))holds.push('Supplier variant changed or expired');
  if(!current?.shipping)holds.push('Canadian shipping unavailable');
  supplierArea=recordedArea(current,o.area);
  if(!supplierArea)holds.push('Exact supplier print position unavailable');
  if(supplierArea&&(plan||prior)&&((plan??prior.plan).templateW!==supplierArea.width||(plan??prior.plan).templateH!==supplierArea.height))
   holds.push('Template does not match supplier print dimensions');
  if(prior&&!areaEvidence(current,prior))holds.push('Supplier print area evidence changed or was not recorded');
  holds.push('Verify supplier quote, FX and delivery promise');
 }
 if(action==='inspect')return reply({draft,receipt:prior,holds,policy:summary(policy),supplierArea});
 if(!prior&&action==='proof'&&(input.version??0)!==(policy?.version??0))return reply({error:'CAPACITY_CHANGED'},409);
 if(prior){
  if(Object.keys(plan).some(k=>plan[k]!==prior.plan[k]))return reply({error:'REVISION_CONFLICT'},409);
  return reply({receipt:prior,holds,duplicate:true});
 }
 if(!o.area.trim()||o.x+plan.width>plan.templateW||o.y+plan.height>plan.templateH)
  return reply({error:'PRINT_BOUNDS'},400);
 if(!o.cost||!o.price)return reply({error:'MISSING_PRICES'},409);
 if(!o.variant&&(!plan.available||plan.capacity<plan.qty))holds.push('Workshop paused or short of capacity');
 const revenue=o.price*plan.qty+plan.shippingPaid;
 const due=o.cost*plan.qty+plan.shipping;
 const fees=Number((BigInt(revenue+plan.tax)*BigInt(plan.feeBps)+9999n)/10000n)+plan.fixed;
 const total=due+plan.packaging+plan.handling+fees;
 const profit=revenue-total;
 const marginBps=Number(BigInt(profit)*10000n/BigInt(revenue));
 if(profit<plan.minimum||BigInt(profit)*10000n<BigInt(plan.margin)*BigInt(revenue))holds.push('Below profit or margin target');
 const gap=o.variant?Math.max(0,due-plan.funds):0;
 if(gap)holds.push('Insufficient settled supplier funds');
 const receipt={design,revision,type,plan,actor,capacityRevision:policy?.version??0,at:Date.now(),draftAt:draft.at,variantRevision:draft.variantRevision,
  route:o.route,variant:o.variant,area:o.area,areaProof:supplierArea&&plan.templateW===supplierArea.width&&plan.templateH===supplierArea.height?{...supplierArea,revision:draft.variantRevision}:null,x:o.x,y:o.y,colour:o.colour,size:o.size,mockup:o.mockup,
  cost:o.cost,price:o.price,revenue,due,fees,total,profit,marginBps,gap,holds,
  status:holds.length?'HOLD':'REVIEW_ONLY',published:false,dispatchAllowed:false};
 if(action==='estimate')return reply({receipt,holds,preview:true});
 if(!await write(db,key,receipt,actor,null))return reply({error:'RELOAD'},409);
 return reply({receipt,holds,duplicate:false});
}

// Page only through the private draft namespace. Keep raw records and operator IDs off the list.
async function queue(db,input,reply){
 const {after,filter}=input;
 if(!exact(input,'action after filter')||typeof filter!=='string'||filter.length>48||!/^[a-z0-9-]*$/.test(filter)||
    typeof after!=='string'||(after&&(!/^[a-z0-9-]{1,48}\.[a-z0-9-]{1,48}\.[a-z]+$/.test(after)||
    !after.startsWith(filter)||!types.includes(after.split('.')[2]))))return reply({error:'QUEUE_FILTER'},400);
 const base=prefix+'draft.';
 const start=base+filter;
 const {results}=await db.prepare(`SELECT d.setting_key,d.setting_value,p.setting_value AS receipt
  FROM app_settings d LEFT JOIN app_settings p
  ON p.setting_key=? || substr(d.setting_key,?) AND p.is_public=0
  WHERE d.is_public=0 AND d.setting_key>? AND d.setting_key<?
  ORDER BY d.setting_key LIMIT 13`)
  .bind(prefix+'proof.',base.length+1,after?base+after:start,start+'~').all();
 const records=results.slice(0,12).map(r=>{
  const d=JSON.parse(r.setting_value),p=r.receipt?JSON.parse(r.receipt):null;
  const {design,revision,options:o}=d;
  if(!slug(design)||!slug(revision)||!types.includes(o?.type)||!valid(o)||d.published!==false||
     r.setting_key!==base+design+'.'+revision+'.'+o.type||
     (p&&(p.design!==design||p.revision!==revision||p.type!==o.type||p.draftAt!==d.at||
       !['REVIEW_ONLY','HOLD'].includes(p.status)||p.dispatchAllowed!==false)))throw Error('QUEUE_MISMATCH');
  return {design,revision,type:o.type,route:o.route,colour:o.colour,size:o.size,
   status:p?.status||'PENDING',at:p?.at??d.at,profit:p?.profit??null,margin:p?.marginBps??null,
   holds:p?p.holds:d.holds};
 });
 return reply({records,next:results.length>12?results[11].setting_key.slice(base.length):''});
}

const summary=p=>p?{version:p.version,available:p.available,units:p.units,at:p.at}:null;
async function configure(db,actor,input,reply){
 const {type,available,units,version}=input;
 if(!types.includes(type))return reply({error:'PRODUCT'},400);
 const key='capacity.'+type;
 const prior=await read(db,key);
 if(exact(input,'action type'))return reply({policy:summary(prior),history:(prior?.history||[]).map(summary)});
 if(!exact(input,'action available type units version')||typeof available!=='boolean'||
    !number(units,1000000)||!number(version,Number.MAX_SAFE_INTEGER-1))return reply({error:'CAPACITY_INPUT'},400);
 if((prior?.version??0)!==version)return reply({error:'CAPACITY_CHANGED'},409);
 if(prior&&prior.available===available&&prior.units===units)return reply({policy:summary(prior)});
 const event={actor,at:Date.now(),units,available,version:version+1};
 const record={...event,history:[...(prior?.history||[]),event].slice(-20)};
 if(!await write(db,key,record,actor,prior))return reply({error:'CAPACITY_CHANGED'},409);
 return reply({policy:summary(record)});
}
