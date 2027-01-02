import {checkNativeOrder} from './pod-order-check.mjs';

const id=n=>Number.isSafeInteger(n)&&n>0;
const code=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(s);
const states={
 new:['planned'],planned:['uncertain','shipped','cancelled','failed'],
 uncertain:['cleared','shipped','cancelled','failed'],cleared:['shipped','cancelled','failed'],
 failed:['cancelled'],
 shipped:['delivered','exception','returned'],exception:['delivered','returned','resolved'],
 resolved:['delivered','returned','exception'],delivered:['returned']
};
function summarize(events,units){
 const parcels=new Map();
 for(const event of events){
  const row=parcels.get(event.parcel)||{parcel:event.parcel,units:event.qty};
  row.state=event.state;
  if(event.tracking)row.tracking=event.tracking;
  parcels.set(event.parcel,row);
 }
 let remaining=units,delivered=0,returned=0,exceptions=0;
 for(const row of parcels.values()){
  if(row.state!=='cancelled')remaining-=row.units;
  if(row.state==='delivered')delivered+=row.units;
  if(row.state==='returned')returned+=row.units;
  if(['failed','uncertain','exception','returned'].includes(row.state))exceptions++;
 }
 return {parcels:[...parcels.values()],remaining,delivered,returned,exceptions};
}
// Operator observations only. Never treat a private entry as a carrier or supplier callback.
export async function tracking({db,actor,input,reply,read,write,exact}){
 const {orderId,line,event,version}=input;
 const error=(reason,status=409)=>reply({error:reason},status);
 const append=event!==undefined;
 if(!id(orderId)||!id(line)||!exact(input,append?'action event line orderId version':'action line orderId'))return error('INPUT',400);
 const key=orderId+'.'+line;
 const frozen=await read(db,'line.'+key);
 if(!frozen||frozen.orderId!==orderId||frozen.line!==line||frozen.route!=='workshop'||!id(frozen.units)||
    frozen.dispatchAllowed!==false)return error('NO_SNAPSHOT');
 const ref='tracking.'+key;
 const prior=await read(db,ref);
 const events=prior?.events||[];
 const report=await checkNativeOrder(db,{action:'orderCheck',orderId},x=>x);
 const holds=[...(report.holds||[])];
 const caseHistory=((await read(db,'case.'+key))?.history||[]).map(({step,reason,at})=>({step,reason,at}));
 if(caseHistory.length&&caseHistory.at(-1).step!=='close')holds.push('Open workshop review');
 const rights=await read(db,'rights.'+frozen.design+'.'+frozen.revision+'.'+frozen.type);
 if(rights&&rights.history.at(-1)?.mode!=='approve')holds.push('Artwork rights on hold');
 const current=report.lines?.find(i=>i.line===line);
 if(!current||current.product!==frozen.product||current.units!==frozen.units||report.amount!==frozen.total)
  holds.push('Order or line changed');
 const item=await db.prepare('SELECT sku,unit_price_cents FROM order_items WHERE order_id=? AND order_item_id=?').bind(orderId,line).first();
 if(item?.sku!==frozen.sku||item?.unit_price_cents!==frozen.price)holds.push('SKU or price changed');
 const result=(duplicate=false)=>reply({...summarize(events,frozen.units),orderId,line,units:frozen.units,
  stage:report.stage||'review',holds,caseHistory,duplicate,version:events.length,
  events:events.map(({actor,...row})=>row),routingApproved:false});
 if(!append)return result();
 if(!exact(event,'id parcel qty state tracking')||!code(event.id)||!code(event.parcel)||!id(event.qty)||
    typeof event.state!=='string'||(event.state==='shipped'?!code(event.tracking):event.tracking!=='')||
    !Number.isSafeInteger(version)||version<0)return error('INPUT',400);
 const existing=events.find(row=>row.id===event.id);
 if(existing)return Object.keys(event).every(k=>event[k]===existing[k])?result(true):error('EVENT_CONFLICT');
 if(version!==events.length)return error('RELOAD');
 if(events.length>=250)return error('HISTORY_FULL');
 const {parcels,remaining}=summarize(events,frozen.units);
 const row=parcels.find(p=>p.parcel===event.parcel);
 if(!states[row?.state||'new']?.includes(event.state))return error('SEQUENCE');
 if(row?row.units!==event.qty:event.qty>remaining)return error('QUANTITY');
 if(['planned','shipped','cleared'].includes(event.state)&&holds.length)return error('ORDER_REVIEW');
 if(event.tracking&&parcels.some(p=>p.tracking===event.tracking))return error('TRACKING_CONFLICT');
 const next={...event,actor,at:Date.now()};
 if(!await write(db,ref,{events:[...events,next]},actor,prior))return error('RELOAD');
 events.push(next);
 return result();
}
