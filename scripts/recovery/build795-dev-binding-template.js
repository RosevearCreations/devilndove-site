// Isolated temporary Development-only Pages bridge, no remote writes.
const TOKEN_HASH='__TOKEN_HASH__',EXPIRES=__EXPIRES__;
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','content-type':'application/json'};
const reply=(x,status=200)=>new Response(JSON.stringify(x),{status,headers});
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
export async function onRequestPost({request,env}){
 if(Date.now()>EXPIRES)return reply({ok:false},410);
 const token=request.headers.get('x-recovery-token')||'';
 if(!/^[a-f0-9]{64}$/.test(token)||hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))!==TOKEN_HASH)return reply({ok:false},403);
 if(Number(request.headers.get('content-length')||0)>4096)return reply({ok:false},400);
 let b;try{const raw=await request.text();if(raw.length>4096)return reply({ok:false},400);b=JSON.parse(raw);}catch{return reply({ok:false},400);}
 const bucket=b?.bucket==='product'?env.PRODUCT_DEV:b?.bucket==='private'?env.PRIVATE_DEV:null;
 if(!bucket)return reply({ok:false},400);
 try{
  const page=await bucket.list({limit:25});
  if(b.action==='list')return reply({ok:true,objects:page.objects.map(o=>({key:o.key,size:o.size,etag:o.etag})),truncated:page.truncated});
  if(b.action!=='get'||typeof b.key!=='string')return reply({ok:false},400);
  const item=page.objects.find(o=>o.key===b.key);
  if(!item||item.size>8*1024*1024||item.size!==b.size)return reply({ok:false},409);
  const object=await bucket.get(item.key,{onlyIf:{etagMatches:item.etag}});
  if(!object?.body||object.etag!==item.etag||object.size!==item.size)return reply({ok:false},409);
  return new Response(object.body,{headers:{...headers,'content-type':'application/octet-stream','etag':object.httpEtag}});
 }catch{return reply({ok:false},503);}
}
