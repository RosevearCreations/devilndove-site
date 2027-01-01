// Private workshop planning allocations only. Never inventory, a public promise or supplier dispatch.
import {verifyCommitment} from './pod-commitment.mjs';
const types=['shirt','sweatshirt','canvas','mug','hoodie','hat','tumbler','poster','sticker','decal','tile','gift'];
const id=n=>Number.isSafeInteger(n)&&n>0;
const key='capacity-allocation';
const sum=(rows,type)=>rows.reduce((n,r)=>n+(r.quantities[type]||0),0);
const active=(rows,now)=>rows.filter(r=>r.expires>now);
const digest=async r=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(r)))),b=>b.toString(16).padStart(2,'0')).join('');
function valid(r){return id(r.orderId)&&Number.isSafeInteger(r.expires)&&r.quantities&&Object.keys(r.quantities).every(t=>types.includes(t)&&id(r.quantities[t]))&&Object.keys(r.quantities).length>0&&/^[a-f0-9]{64}$/.test(r.fingerprint)}
export async function allocation({db,actor,input,reply,read,write}){
 const {mode,orderId,version}=input,bad=(error,status=409)=>reply({error},status);
 if(!id(orderId)||!['allocationRead','allocate','releaseAllocation'].includes(mode)||
    Object.keys(input).sort().join(' ')!==(mode==='allocationRead'?'action mode orderId':'action mode orderId version'))return bad('INPUT',400);
 const now=Date.now(),prior=await read(db,key),state=prior||{version:0,rows:[],history:[]};
 if(!Number.isSafeInteger(state.version)||!Array.isArray(state.rows)||state.rows.length>100||!state.rows.every(valid)||
   new Set(state.rows.map(r=>r.orderId)).size!==state.rows.length||!Array.isArray(state.history)||state.history.length>1000)return bad('ALLOCATION_REVIEW');
 const rows=active(state.rows,now),existing=rows.find(r=>r.orderId===orderId);
 const plan=await read(db,'commitment.'+orderId);
 const shape=async (record,knownCurrent)=>{
  const open=active(record.rows,now),mine=open.find(r=>r.orderId===orderId);
  const policies=[];
  for(const type of types){
   const p=await read(db,'capacity.'+type);
   if(!p)continue;
   if(!Number.isSafeInteger(p.units)||p.units<0||typeof p.available!=='boolean')throw Error('CAPACITY_REVIEW');
   const allocated=sum(open,type);
   policies.push({type,limit:p.units,available:p.available===true,allocated,remaining:p.available?Math.max(0,p.units-allocated):0});
  }
  const workshop=Array.isArray(plan?.lines)?plan.lines.filter(l=>l.route==='workshop'):[];
  let eligible=false;
  if(!mine&&workshop.length>0&&workshop.length<=4&&!plan.amendment&&plan.expires>now&&record.history.length<1000&&open.length<100&&await verifyCommitment(db,orderId,now)){
   const wanted={};
   for(const l of workshop){const type=l.source.split('.')[2];wanted[type]=(wanted[type]||0)+l.units}
   eligible=Object.entries(wanted).every(([type,qty])=>policies.some(p=>p.type===type&&p.available&&p.remaining>=qty));
  }
  return {version:record.version,eligible,allocation:mine?{expires:mine.expires,quantities:mine.quantities,current:Object.keys(mine.quantities).every(type=>policies.some(p=>p.type===type&&p.available&&p.allocated<=p.limit))&&(knownCurrent??(!!plan&&Array.isArray(plan.lines)&&plan.lines.filter(l=>l.route==='workshop').length<=4&&await digest(plan)===mine.fingerprint&&await verifyCommitment(db,orderId,now)))}:null,
   policies,stockReserved:false,routingApproved:false};
 };
 if(mode==='allocationRead')return reply(await shape(state));
 if(version!==state.version)return bad('RELOAD');
 if(state.history.length>=1000)return bad('ALLOCATION_LIMIT');
 if(mode==='releaseAllocation'){
  if(!existing)return bad('NO_ALLOCATION');
  const next={version:version+1,rows:rows.filter(r=>r.orderId!==orderId),history:[...state.history,{orderId,actor,at:now,mode:'release',prior:existing}]};
  if(!await write(db,key,next,actor,prior))return bad('RELOAD');
  return reply({...await shape(next),saved:true});
 }
 if(!plan||plan.amendment||!Array.isArray(plan.lines)||plan.lines.filter(l=>l.route==='workshop').length>4||!await verifyCommitment(db,orderId,now))return bad('PLAN_REVIEW');
 const quantities={};
 for(const line of plan.lines){
  if(line.route!=='workshop')continue;
  const type=line.source.split('.')[2];
  if(!types.includes(type)||!id(line.units))return bad('PLAN_REVIEW');
  quantities[type]=(quantities[type]||0)+line.units;
  if(!id(quantities[type]))return bad('PLAN_REVIEW');
 }
 if(!Object.keys(quantities).length)return bad('NO_WORKSHOP_LINES');
 const fingerprint=await digest(plan);
 if(existing&&existing.fingerprint===fingerprint)return reply({...await shape(state,true),duplicate:true});
 if(existing)return bad('RELEASE_PRIOR');
 if(rows.length===100)return bad('ALLOCATION_LIMIT');
 for(const [type,qty] of Object.entries(quantities)){
  const p=await read(db,'capacity.'+type);
  if(!p?.available||!id(p.units)||sum(rows,type)+qty>p.units)return bad('CAPACITY_REVIEW');
 }
 const record={orderId,quantities,fingerprint,expires:plan.expires};
 const next={version:version+1,rows:[...rows,record],history:[...state.history,{orderId,actor,at:now,mode:'allocate',record}]};
 if(!await write(db,key,next,actor,prior))return bad('RELOAD');
 return reply({...await shape(next,true),saved:true});
}
