// Printify documented HMAC-SHA256 signature, verified before parsing. Private review-only receipt.
// No endpoint registration, provider request, order mutation, refund, notification or dispatch.
const prefix='site.admin.printing.v1.';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const resource=/^[a-f0-9]{24}$/;
const topics=new Set(['order:created','order:updated','order:line-item:canceled','order:sent-to-production','order:shipment:created','order:shipment:delivered','order:refunded']);
const validId=s=>typeof s==='string'&&(resource.test(s)||uuid.test(s));
const id=n=>Number.isSafeInteger(n)&&n>0;
const limit=65536;
const encoder=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const bad=(error,status=409)=>({ok:false,error,status,routingApproved:false,dispatchAllowed:false});
async function readBody(request){
 const length=Number(request.headers.get('Content-Length'));
 if(!id(length)||length>limit||!request.body)return null;
 const reader=request.body.getReader(),out=new Uint8Array(length);
 let cursor=0,chunks=0;
 try{for(;;){
  const {done,value}=await reader.read();
  if(done)return cursor===length?out:null;
  if(++chunks>4096||cursor+value.byteLength>length){await reader.cancel();return null}
  out.set(value,cursor);cursor+=value.byteLength;
 }}finally{reader.releaseLock()}
}
// Require an explicit timezone and a real calendar timestamp; Date.parse alone
// silently rolls impossible dates and 24:00 into a different event time.
function date(s){
 if(typeof s!=='string'||s.length>40)return NaN;
 const m=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(s);
 if(!m)return NaN;
 const local=m[1]+'T'+m[2]+(m[3]||'')+'Z',wall=Date.parse(local);
 if(!Number.isFinite(wall)||new Date(wall).toISOString().slice(0,19)!==local.slice(0,19))return NaN;
 return Date.parse(m[1]+'T'+m[2]+(m[3]||'')+m[4]);
}
export async function verifyPrintifyEvent(request,secret,shopId,now=Date.now()){
 if(typeof secret!=='string'||secret.length<20||secret.length>256||!id(shopId))return bad('CONFIG_REQUIRED',503);
 if(request.method!=='POST'||request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return bad('FORMAT',400);
 const signature=request.headers.get('X-Pfy-Signature');
 if(!/^sha256=[a-f0-9]{64}$/.test(signature||''))return bad('SIGNATURE',403);
 const raw=await readBody(request);if(!raw)return bad('SIZE',413);
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const mac=Uint8Array.from(signature.slice(7).match(/../g),x=>parseInt(x,16));
 if(!await crypto.subtle.verify('HMAC',key,mac,raw))return bad('SIGNATURE',403);
 let event;
 try{event=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{return bad('FORMAT',400)}
 const r=event?.resource,d=r?.data,at=date(event?.created_at);
 if(typeof event?.id!=='string'||!uuid.test(event.id)||!topics.has(event?.type)||r?.type!=='order'||!validId(r.id)||d?.shop_id!==shopId||
  !Number.isFinite(at)||at>now+300000||at<now-3*86400000)return bad('EVENT_REVIEW');
 let lines=[];
 if(event.type==='order:shipment:created'){
  if(!Array.isArray(d.line_item_ids)||!d.line_item_ids.length||d.line_item_ids.length>100||!d.line_item_ids.every(validId)||
   new Set(d.line_item_ids).size!==d.line_item_ids.length)return bad('LINE_REVIEW');
  lines=d.line_item_ids;
 }
 if(event.type==='order:line-item:canceled'){
  if(!validId(d.line_item_id))return bad('LINE_REVIEW');
  lines=[d.line_item_id];
 }
 // Do not copy customer, address, SKU, tracking number, URLs or raw payload.
 return {ok:true,event:{id:event.id,topic:event.type,order:r.id,shopId,at,lines:[...lines].sort(),digest:hex(await crypto.subtle.digest('SHA-256',raw))}};
}
async function read(db,key){
 const row=await db.prepare('SELECT setting_value,is_public FROM app_settings WHERE setting_key=?').bind(prefix+key).first();
 if(!row)return null;if(row.is_public!==0)throw Error('PRIVATE_ONLY');return JSON.parse(row.setting_value);
}
// Canonical mapping identity is independent of array ordering; it is never returned to the operator.
async function mappingDigest(mapping){
 const lines=mapping.lines.map(l=>[l.providerLine,l.line]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 return hex(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify([mapping.shopId,mapping.providerOrder,mapping.orderId,lines]))));
}
// A future server-owned mapping must bind an approved native funding/fulfilment reference.
// This helper cannot create mappings. An event is always a review observation, never a native transition.
export async function recordPrintifyEvent(db,request,secret,shopId,now=Date.now()){
 try{
  const verified=await verifyPrintifyEvent(request,secret,shopId,now);if(!verified.ok)return verified;
  const e=verified.event,lookup=await read(db,'supplier-order.'+e.order);
  if(!lookup||lookup.shopId!==shopId||lookup.providerOrder!==e.order||!id(lookup.orderId)||lookup.dispatchAllowed!==false||
    !Array.isArray(lookup.lines)||!lookup.lines.length||lookup.lines.length>100||
    lookup.lines.some(l=>!validId(l.providerLine)||!id(l.line))||
    new Set(lookup.lines.map(l=>l.providerLine)).size!==lookup.lines.length||
    new Set(lookup.lines.map(l=>l.line)).size!==lookup.lines.length)return bad('MAPPING_REQUIRED');
  const nativeLines=e.lines.map(p=>lookup.lines.find(l=>l.providerLine===p)?.line);
  if(nativeLines.some(n=>!id(n)))return bad('LINE_REVIEW');
  const fingerprint=await mappingDigest(lookup);
  const k='supplier-event.'+e.id,existing=await read(db,k);
  if(existing)return existing.digest===e.digest&&existing.orderId===lookup.orderId&&existing.mappingDigest===fingerprint?{ok:true,duplicate:true,status:200,routingApproved:false,dispatchAllowed:false}:bad('EVENT_CONFLICT');
  const receipt={eventId:e.id,topic:e.topic,orderId:lookup.orderId,providerOrder:e.order,shopId,at:e.at,lines:nativeLines.sort((a,b)=>a-b),
   digest:e.digest,mappingDigest:fingerprint,receivedAt:now,state:'REVIEW_ONLY',dispatchAllowed:false};
  const res=await db.prepare('INSERT INTO app_settings(setting_key,setting_value,is_public,updated_at) VALUES(?,?,0,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO NOTHING').bind(prefix+k,JSON.stringify(receipt)).run();
  if(res.meta?.changes===1)return {ok:true,recorded:true,status:200,routingApproved:false,dispatchAllowed:false};
  const raced=await read(db,k);return raced?.digest===e.digest&&raced.orderId===lookup.orderId&&raced.mappingDigest===fingerprint?{ok:true,duplicate:true,status:200,routingApproved:false,dispatchAllowed:false}:bad('EVENT_CONFLICT');
 }catch{return bad('EVENT_UNAVAILABLE',503)}
}

// Exact receipt lookup for an authenticated administrator. No raw payload, provider identifiers,
// customer information, inferred shipment quantities, or mutation are exposed.
export async function reviewPrintifyReceipt({db,input,reply}){
 const {orderId,eventId}=input,bad=(error,status=409)=>reply({error},status);
 if(Object.keys(input).sort().join(' ')!=='action eventId mode orderId'||input.mode!=='receipt'||!id(orderId)||typeof eventId!=='string'||!uuid.test(eventId))return bad('INPUT',400);
 const receipt=await read(db,'supplier-event.'+eventId);
 if(!receipt||receipt.orderId!==orderId||receipt.eventId!==eventId)return bad('RECEIPT_REQUIRED',404);
 if(receipt.state!=='REVIEW_ONLY'||receipt.dispatchAllowed!==false||!topics.has(receipt.topic)||
   !validId(receipt.providerOrder)||!id(receipt.shopId)||!id(receipt.at)||!id(receipt.receivedAt)||!Array.isArray(receipt.lines)||
   receipt.lines.length>100||!receipt.lines.every(id)||new Set(receipt.lines).size!==receipt.lines.length||
   !/^[a-f0-9]{64}$/.test(receipt.digest||''))return bad('RECEIPT_REVIEW');
 const mapping=await read(db,'supplier-order.'+receipt.providerOrder);
 const order=await db.prepare('SELECT order_id FROM orders WHERE order_id=?').bind(orderId).first();
 const {results:lines}=await db.prepare('SELECT order_item_id FROM order_items WHERE order_id=? ORDER BY order_item_id LIMIT 101').bind(orderId).all();
 const current=!!order&&Array.isArray(lines)&&lines.length<=100&&mapping?.orderId===orderId&&mapping.shopId===receipt.shopId&&mapping.providerOrder===receipt.providerOrder&&
  mapping.dispatchAllowed===false&&Array.isArray(mapping.lines)&&mapping.lines.length>0&&mapping.lines.length<=100&&
  mapping.lines.every(l=>validId(l.providerLine)&&id(l.line)&&lines.some(n=>n.order_item_id===l.line))&&
  new Set(mapping.lines.map(l=>l.line)).size===mapping.lines.length&&new Set(mapping.lines.map(l=>l.providerLine)).size===mapping.lines.length&&
  receipt.lines.every(n=>mapping.lines.some(l=>l.line===n))&&receipt.mappingDigest===await mappingDigest(mapping);
 return reply({eventId,orderId,topic:receipt.topic,at:receipt.at,receivedAt:receipt.receivedAt,lines:receipt.lines,current,
  state:'REVIEW_ONLY',routingApproved:false,dispatchAllowed:false});
}
