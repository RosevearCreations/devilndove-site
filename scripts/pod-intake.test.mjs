import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {deflateSync} from 'node:zlib';
import {printIntake,pngInfo,intakeStatus} from './pod-intake.mjs';
const requestKey='cr_test_abcdef12',token='upload_'+'a'.repeat(32),origin='https://test.invalid';
function chunk(type,bytes){
 const header=Buffer.alloc(8);header.writeUInt32BE(bytes.length);header.write(type,4);
 let crc=0xffffffff;
 for(const b of Buffer.concat([Buffer.from(type),bytes])){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const sum=Buffer.alloc(4);sum.writeUInt32BE((crc^0xffffffff)>>>0);
 return Buffer.concat([header,bytes,sum]);
}
function png(width=1,height=1){
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.from([0,100,20,40,255]))),chunk('IEND',Buffer.alloc(0))]);
}
const copy=b=>Uint8Array.from(b).buffer;
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec("CREATE TABLE custom_requests(custom_request_id INTEGER PRIMARY KEY,request_key TEXT,upload_token TEXT,created_at TEXT);");
 sql.prepare('INSERT INTO custom_requests VALUES(?,?,?,CURRENT_TIMESTAMP)').run(7,requestKey,token);
 const DB={prepare:q=>({bind:(...args)=>({first:async()=>q.includes('FROM sessions')?(args[0]==='admin'?{user_id:1,is_active:1,role:'admin'}:null):sql.prepare(q).get(...args)})})};
 const objects=new Map();let writes=0;
 const bucket={head:async key=>objects.get(key)||null,get:async key=>objects.get(key)||null,put:async(key,bytes,o)=>{
  if(objects.has(key))return null;
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  if(Buffer.from(digest).toString('hex')!==o.sha256)throw Error('digest');
  if(objects.has(key))return null;
  assert.equal(o.onlyIf.get('If-None-Match'),'*');
  const obj={size:bytes.byteLength,body:new Uint8Array(bytes),checksums:{sha256:digest},customMetadata:o.customMetadata};
  objects.set(key,obj);writes++;return obj;
 }};
 const env={DB,CAIP_PRIVATE_MEDIA_BUCKET:bucket,POD_CUSTOMER_UPLOAD_ENABLED:'true'};
 const send=async(mode,body,headers={},envOverride={})=>{
  const base=mode==='review'?{'Content-Type':'application/json',Cookie:'dd_auth_token=admin'}:{'Content-Type':'image/png','X-Print-Request':requestKey,'X-Print-Token':token,'X-Print-Rights':'attested'};
  const req=new Request(origin+'/api/custom-request-reference-upload?mode='+mode,{method:'POST',headers:{Origin:origin,'Content-Length':String(typeof body==='string'?Buffer.byteLength(body):body.length),...base,...headers},body});
  const res=await printIntake({env:{...env,...envOverride},request:req},mode);
  if(res.headers.get('Content-Type')==='application/octet-stream')return {body:new Uint8Array(await res.arrayBuffer()),headers:res.headers};
  return {...await res.json(),status:res.status};
 };
 return {send,sql,objects,env,bucket,writes:()=>writes};
}
test('private print intake remains disabled by default, validates ownership and refuses public bucket fallback',async()=>{
 const x=fixture();
 assert.equal((await intakeStatus({env:{}}).json()).enabled,false);
 assert.equal((await x.send('private-print',png(),{},{POD_CUSTOMER_UPLOAD_ENABLED:'false'})).error,'UPLOAD_DISABLED');
 assert.equal((await x.send('private-print',png(),{},{CAIP_PRIVATE_MEDIA_BUCKET:undefined,PRODUCT_MEDIA_BUCKET:x.bucket})).error,'PRIVATE_STORAGE_UNAVAILABLE');
 assert.equal((await x.send('private-print',png(),{},{PRODUCT_MEDIA_BUCKET:x.bucket})).error,'PRIVATE_STORAGE_UNAVAILABLE');
 assert.equal((await x.send('private-print',png(),{Origin:'https://other.invalid'})).error,'SAME_ORIGIN');
 assert.equal((await x.send('private-print',png(),{'X-Print-Token':'upload_'+'b'.repeat(32)})).error,'REQUEST_TOKEN');
 assert.equal((await x.send('private-print',png(),{'X-Print-Rights':'no'})).error,'INPUT');
 x.sql.exec("UPDATE custom_requests SET created_at=datetime('now','-2 days')");
 assert.equal((await x.send('private-print',png())).error,'REQUEST_TOKEN');
 assert.equal(x.writes(),0);
});
test('bounded PNG structural validation, immutable upload and private authenticated download',async()=>{
 const x=fixture(),bytes=png();
 assert.deepEqual(pngInfo(copy(bytes)),{width:1,height:1});
 for(const invalid of [Buffer.from('<svg/>'),bytes.subarray(0,-2),png(5000,5000),Buffer.concat([bytes,Buffer.from('x')])]){
  assert.equal((await x.send('private-print',invalid)).error,'PNG_REQUIRED');
 }
 assert.equal((await x.send('private-print',bytes,{'Content-Length':'1'})).error,'SIZE');
 const result=await x.send('private-print',bytes);
 assert.deepEqual(result,{ok:true,recorded:true,duplicate:false,status:200});
 assert.equal((await x.send('private-print',bytes)).duplicate,true);
 assert.equal((await x.send('private-print',png(2,1))).error,'FILE_ALREADY_RECORDED');
 assert.equal(x.writes(),1);
 const ask=JSON.stringify({mode:'status',requestId:7});
 assert.equal((await x.send('review',ask,{Cookie:'dd_auth_token=member'})).error,'ADMIN_REQUIRED');
 const status=await x.send('review',ask);assert.equal(status.record.width,1);
 assert.equal(status.record.rights,'customer-attested; not approved');assert.equal(status.record.published,false);
 assert.equal((await x.send('review',JSON.stringify({mode:'download',requestId:8}))).error,'REQUEST_REQUIRED');
 const download=await x.send('review',JSON.stringify({mode:'download',requestId:7}));
 assert.deepEqual(Buffer.from(download.body),bytes);
 assert.match(download.headers.get('Content-Disposition'),/attachment/);
 assert.equal(download.headers.get('Cache-Control'),'private, no-store');
});
test('concurrent private intake cannot replace an accepted file',async()=>{
 const x=fixture();const results=await Promise.all(Array.from({length:8},(_,i)=>x.send('private-print',png(i+1,1))));
 assert.equal(results.filter(r=>r.ok).length,1);assert.equal(x.writes(),1);
});
test('existing endpoint routes only the explicit private modes, preserving generic GET method boundary',async()=>{
 const {onRequestPost,onRequestGet}=await import('../functions/api/custom-request-reference-upload.js');
 const x=fixture();
 const get=mode=>onRequestGet({env:x.env,request:new Request(origin+'/api/custom-request-reference-upload'+mode)});
 assert.equal(get('').status,405);
 assert.equal((await get('?mode=private-print').json()).enabled,true);
 const bytes=png();
 const request=new Request(origin+'/api/custom-request-reference-upload?mode=private-print',{method:'POST',headers:{Origin:origin,'Content-Type':'image/png','Content-Length':String(bytes.length),'X-Print-Request':requestKey,'X-Print-Token':token,'X-Print-Rights':'attested'},body:bytes});
 assert.equal((await (await onRequestPost({env:x.env,request})).json()).recorded,true);
 const corrupt=Uint8Array.from(bytes);corrupt[29]^=1;
 assert.equal(pngInfo(corrupt.buffer),null);
});

test('unsupported or corrupt PNG metadata is rejected before immutable storage',async()=>{
 const x=fixture(),base=png(),insert=(...chunks)=>Buffer.concat([base.subarray(0,33),...chunks,base.subarray(33)]);
 const good=chunk('sRGB',Buffer.from([0]));
 assert.deepEqual(pngInfo(copy(insert(good))),{width:1,height:1});
 for(const bytes of [insert(good,good),insert(chunk('sRGB',Buffer.from([5]))),
  insert(chunk('gAMA',Buffer.alloc(4))),insert(chunk('tRNS',Buffer.alloc(6))),
  insert(chunk('pHYs',Buffer.alloc(5000))),insert(chunk('PLTE',Buffer.alloc(4))),
  Buffer.concat([base.subarray(0,-12),good,base.subarray(-12)])]){
  assert.equal((await x.send('private-print',bytes)).error,'PNG_REQUIRED');
 }
 const corrupted=Buffer.from(good);corrupted[corrupted.length-1]^=1;
 assert.equal((await x.send('private-print',insert(corrupted))).error,'PNG_REQUIRED');
 assert.equal(x.writes(),0);
});
