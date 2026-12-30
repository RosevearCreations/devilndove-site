import {tracking} from './pod-tracking.mjs';
const id=n=>Number.isSafeInteger(n)&&n>0;
const codes=['damage','missing','return','billing','other'];
// Private triage only. Neither a refund instruction nor evidence of a refund.
export async function cases(ctx){
 const {db,input,actor,read,write,reply,prefix,exact}=ctx;
 const {after,orderId,line,version,step,reason}=input;
 const bad=(error,status=409)=>reply({error},status);
 if(input.action==='caseReview'){
  if(!exact(input,'action line orderId reason step version')||!id(orderId)||!id(line)||!Number.isSafeInteger(version)||version<0||
    !['open','refer','close'].includes(step)||(step==='open'?!codes.includes(reason):reason!==''))return bad('INPUT',400);
  const suffix=orderId+'.'+line;
  const snapshot=await read(db,'line.'+suffix);
  if(snapshot?.line!==line||snapshot.orderId!==orderId||snapshot.route!=='workshop'||snapshot.dispatchAllowed!==false)return bad('NO_SNAPSHOT');
  const key='case.'+suffix;
  const prior=await read(db,key);
  const history=prior?.history||[];
  if(history.length!==version||history.length>=100||(history.length===99&&step!=='close'))return bad('RELOAD');
  const state=history.at(-1)?.step||'close';
  if(!({close:['open'],open:['refer','close'],refer:['close']})[state]?.includes(step))return bad('SEQUENCE');
  if(!await write(db,key,{history:[...history,{actor,step,reason:reason||history.at(-1).reason,at:Date.now()}]},actor,prior))return bad('RELOAD');
  return reply({recorded:true,version:version+1,refundIssued:false,routingApproved:false});
 }
 if(!exact(input,'action after orderId')||typeof after!=='string'||(orderId!==null&&!id(orderId))||
    (after&&(!/^[1-9]\d{0,15}\.[1-9]\d{0,15}$/.test(after)||(orderId!==null&&!after.startsWith(orderId+'.')))))return bad('INPUT',400);
 const base=prefix+'line.',start=base+(orderId===null?'':orderId+'.');
 const {results}=await db.prepare('SELECT setting_key FROM app_settings WHERE is_public=0 AND setting_key>? AND setting_key<? ORDER BY setting_key LIMIT 5')
  .bind(after?base+after:start,start+'~').all();
 const records=[];
 for(const {setting_key} of results.slice(0,4)){
  const suffix=setting_key.slice(base.length);
  const [orderId,line]=suffix.split('.').map(Number);
  if(!id(orderId)||!id(line)||suffix!==orderId+'.'+line||!setting_key.startsWith(start))return bad('LINE_KEY');
  const summary=await tracking({...ctx,input:{action:'tracking',orderId,line},reply:x=>x});
  if(summary.error)return bad('RELOAD');
  const {units,stage,remaining,delivered,returned,exceptions,holds,caseHistory}=summary;
  records.push({orderId,line,units,stage,remaining,delivered,returned,exceptions,holds,caseHistory});
 }
 return reply({records,next:results.length>4?results[3].setting_key.slice(base.length):'',routingApproved:false});
}
