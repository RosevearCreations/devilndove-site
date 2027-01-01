// Private print artwork: separate bucket, exact native request token, one immutable file per request.
import {getAdminUserFromRequest} from '../functions/api/_lib/adminAudit.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const fail=(error,status=400)=>reply({ok:false,error},status);
const id=n=>Number.isSafeInteger(n)&&n>0;
const max=8*1048576,hash=/^[a-f0-9]{64}$/;
const toHex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const bucketOf=env=>{
 const b=env.CAIP_PRIVATE_MEDIA_BUCKET;
 return b&&![env.CUSTOM_REQUEST_MEDIA_BUCKET,env.PRODUCT_MEDIA_BUCKET,env.MEDIA_BUCKET,env.R2_PRODUCT_MEDIA].filter(Boolean).includes(b)?b:null;
};
export function intakeStatus({env}){return reply({enabled:env.POD_CUSTOMER_UPLOAD_ENABLED==='true'&&!!bucketOf(env)})}
// Verify PNG signature, IHDR, bounded dimensions, ordered image chunks and exact end.
// A structural review is not a malware scan or decoded image-quality assessment.
export function pngInfo(buffer){
 const u=new Uint8Array(buffer),d=new DataView(buffer);
 if(u.length<57||u.length>max||toHex(u.slice(0,8).buffer)!=='89504e470d0a1a0a')return null;
 let p=8,w,h,colour,idat=false,afterData=false;
 const seen=new Set();
 const allowed=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','sRGB','cHRM','pHYs']);
 for(let chunks=0;p+12<=u.length&&chunks<4096;chunks++){
  const len=d.getUint32(p),type=String.fromCharCode(...u.slice(p+4,p+8));
  if(len>u.length-p-12||!allowed.has(type))return null;
  if(chunks===0){
   if(type!=='IHDR'||len!==13)return null;
   let crc=0xffffffff;
   for(const b of u.slice(p+4,p+21)){crc^=b;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
   if(((crc^0xffffffff)>>>0)!==d.getUint32(p+21))return null;
   w=d.getUint32(p+8);h=d.getUint32(p+12);colour=u[p+17];
   // Accept ordinary 8-bit RGB/RGBA PNGs; require browser-exported static PNG.
   if(!w||!h||w>10000||h>10000||w*h>16000000||u[p+16]!==8||![2,6].includes(u[p+17])||u[p+18]||u[p+19]||u[p+20])return null;
  }else if(type==='IHDR')return null;
  if(!['IHDR','IDAT','IEND'].includes(type)){
   // Bound metadata work irrespective of file size; reject duplicate or late ancillary chunks.
   if(idat||seen.has(type))return null;
   const valid=type==='PLTE'?len>=3&&len<=768&&len%3===0:
    type==='tRNS'?colour===2&&len===6:
    type==='gAMA'?len===4&&d.getUint32(p+8)>0:
    type==='sRGB'?len===1&&u[p+8]<=3:
    type==='cHRM'?len===32:
    type==='pHYs'?len===9&&u[p+16]<=1:false;
   if(!valid||(['gAMA','sRGB','cHRM'].includes(type)&&seen.has('PLTE'))||
      (type==='PLTE'&&seen.has('tRNS')))return null;
   let crc=0xffffffff;
   for(const b of u.subarray(p+4,p+8+len)){crc^=b;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
   if(((crc^0xffffffff)>>>0)!==d.getUint32(p+8+len))return null;
   seen.add(type);
  }
  if(type==='IDAT'){if(!len||afterData)return null;idat=true}else if(idat)afterData=true;
  if(type==='IEND')return len===0&&idat&&p+12===u.length&&d.getUint32(p+8)===0xae426082?{width:w,height:h}:null;
  p+=len+12;
 }
 return null;
}
async function bounded(request,length){
 if(!request.body)return null;
 const reader=request.body.getReader(),bytes=new Uint8Array(length);
 let at=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)return at===length?bytes.buffer:null;
   if(at+value.byteLength>length){await reader.cancel();return null}
   bytes.set(value,at);at+=value.byteLength;
  }
 }finally{reader.releaseLock()}
}
const objectKey=n=>'private-print-intake/v1/'+n+'/artwork';
function metadata(o,n){
 const m=o?.customMetadata,digest=m?.digest;
 if(!o||!m||m.request!==String(n)||m.rights!=='attested'||!hash.test(digest||'')||
  !o.checksums?.sha256||toHex(o.checksums.sha256)!==digest||!id(o.size)||o.size>max||
  !id(Number(m.width))||!id(Number(m.height))||Number(m.width)>10000||Number(m.height)>10000||Number(m.width)*Number(m.height)>16000000)return null;
 return {requestId:n,digest,width:Number(m.width),height:Number(m.height),bytes:o.size,rights:'customer-attested; not approved',published:false};
}
export async function printIntake({request,env},mode){
 try{
  if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('SAME_ORIGIN',403);
  const db=env.DB||env.DD_DB,bucket=bucketOf(env);
  if(!db||!bucket)return fail('PRIVATE_STORAGE_UNAVAILABLE',503);
  if(mode==='review'){
   if(!await getAdminUserFromRequest(request,env))return fail('ADMIN_REQUIRED',403);
   const len=Number(request.headers.get('Content-Length'));
   if(request.headers.get('Content-Type')!=='application/json'||!id(len)||len>512)return fail('INPUT');
   const raw=await bounded(request,len);if(!raw)return fail('INPUT');
   const b=JSON.parse(new TextDecoder().decode(raw)),n=b?.requestId;
   if(!id(n)||!['status','download'].includes(b.mode)||Object.keys(b).sort().join(' ')!=='mode requestId')return fail('INPUT');
   const row=await db.prepare('SELECT custom_request_id FROM custom_requests WHERE custom_request_id=? LIMIT 1').bind(n).first();
   if(row?.custom_request_id!==n)return fail('REQUEST_REQUIRED',404);
   const object=b.mode==='download'?await bucket.get(objectKey(n)):await bucket.head(objectKey(n)),record=metadata(object,n);
   if(!object)return b.mode==='status'?reply({ok:true,record:null}):fail('FILE_REQUIRED',404);
   if(!record)return fail('INTEGRITY',409);
   if(b.mode==='download')return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="print-artwork.bin"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
   return reply({ok:true,record});
  }
  if(env.POD_CUSTOMER_UPLOAD_ENABLED!=='true')return fail('UPLOAD_DISABLED',409);
  const requestKey=request.headers.get('X-Print-Request'),token=request.headers.get('X-Print-Token'),length=Number(request.headers.get('Content-Length'));
  if(!/^cr_[a-z0-9]{1,16}_[0-9a-f]{8}$/.test(requestKey||'')||!/^upload_[a-f0-9]{32}$/.test(token||'')||
    request.headers.get('X-Print-Rights')!=='attested'||request.headers.get('Content-Type')!=='image/png')return fail('INPUT');
  if(!id(length)||length>max)return fail('SIZE',413);
  const row=await db.prepare("SELECT custom_request_id FROM custom_requests WHERE request_key=? AND upload_token=? AND julianday(created_at) BETWEEN julianday('now','-1 day') AND julianday('now') LIMIT 1").bind(requestKey,token).first();
  if(!id(row?.custom_request_id))return fail('REQUEST_TOKEN',403);
  const n=row.custom_request_id,key=objectKey(n),bytes=await bounded(request,length);
  if(!bytes)return fail('SIZE',413);
  const info=pngInfo(bytes);
  if(!info)return fail('PNG_REQUIRED',415);
  const digest=toHex(await crypto.subtle.digest('SHA-256',bytes));
  const existing=await bucket.head(key);
  if(existing){const record=metadata(existing,n);return record?.digest===digest?reply({ok:true,recorded:true,duplicate:true}):fail('FILE_ALREADY_RECORDED',409)}
  const saved=await bucket.put(key,bytes,{sha256:digest,onlyIf:new Headers({'If-None-Match':'*'}),customMetadata:{request:String(n),rights:'attested',digest,width:String(info.width),height:String(info.height)},httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'}});
  if(!metadata(saved,n))return fail('RECHECK',409);
  return reply({ok:true,recorded:true,duplicate:false});
 }catch{return fail('PRIVATE_INTAKE_UNAVAILABLE',503)}
}
