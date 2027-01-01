// Private operator archive. No public URL, listing, overwrite, delete or supplier capability.
const prefix='site.admin.printing.v1.';
const slug=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const verified=(object,digest)=>object?.size>0&&object.checksums?.sha256&&
 Array.from(new Uint8Array(object.checksums.sha256),b=>b.toString(16).padStart(2,'0')).join('')===digest;
// HEAD only; never returns file keys, uploader identities or checksums to the caller.
export async function archiveEvidence(bucket,suffix,match,approval){
 if(!bucket||!hash(match?.original)||!hash(match?.print)||!Number.isSafeInteger(approval?.actor))return false;
 try{
  const objects=await Promise.all(['original','print'].map(part=>bucket.head('private-print/v1/'+suffix+'/'+part+'/'+match[part])));
  return ['original','print'].every((part,i)=>verified(objects[i],match[part])&&
   /^[1-9]\d*$/.test(objects[i].customMetadata?.operator)&&objects[i].customMetadata.operator!==String(approval.actor));
 }catch{return false}
}
export async function archive(db,bucket,actor,request,reply){
 const fail=(error,status=409)=>reply({error},status);
 const header=name=>request.headers.get('X-Print-'+name);
 const design=header('Design'),revision=header('Revision'),type=header('Type'),mode=header('Mode'),part=header('File');
 const upload=mode==='store',download=mode==='download',decision=mode==='approve'||mode==='hold';
 if(!slug(design)||!slug(revision)||!slug(type)||!(upload||download||decision||mode==='status')||
    (upload||download?!['original','print'].includes(part):part!==null))return fail('INPUT',400);
 const length=Number(request.headers.get('Content-Length')||0);
 if(!Number.isSafeInteger(length)||(upload?length<1||length>(part==='print'?12:32)*1048576:length!==0))return fail('SIZE',413);
 if(!bucket)return fail('STORAGE_UNAVAILABLE',503);
 const suffix=design+'.'+revision+'.'+type;
 const read=async key=>{
  const row=await db.prepare('SELECT setting_value,is_public FROM app_settings WHERE setting_key=?').bind(prefix+key+suffix).first();
  if(!row)return null;
  if(row.is_public!==0)throw Error();
  return JSON.parse(row.setting_value);
 };
 const match=await read('match.');
 if(!match||match.design!==design||match.revision!==revision||match.type!==type||match.dispatchAllowed!==false||
    !hash(match.original)||!hash(match.print)||!Number.isSafeInteger(match.actor))return fail('MATCH_REQUIRED');
 const key=file=>'private-print/v1/'+suffix+'/'+file+'/'+match[file];
 if(upload||download){
  const object=download?await bucket.get(key(part)):await bucket.head(key(part));
  if(object&&!verified(object,match[part]))return fail('INTEGRITY');
  if(download){
   if(!object)return fail('FILE_REQUIRED');
   return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+part+'.bin"',
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }
  if(header('Digest')!==match[part])return fail('WRONG_FILE');
  if(!object){
   const result=await bucket.put(key(part),request.body,{sha256:match[part],onlyIf:new Headers({'If-None-Match':'*'}),
    customMetadata:{operator:String(actor)},httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'}});
   if(!result||!verified(result,match[part]))return fail('RECHECK');
  }
 }
 const [original,print,prior]=await Promise.all([bucket.head(key('original')),bucket.head(key('print')),read('rights.')]);
 const ready={original:!!verified(original,match.original),print:!!verified(print,match.print)};
 const independent=actor!==match.actor&&[original,print].every(o=>/^[1-9]\d*$/.test(o?.customMetadata?.operator)&&o.customMetadata.operator!==String(actor));
 const history=prior?.history||[];
 if(decision){
  if(!ready.original||!ready.print)return fail('FILE_REQUIRED');
  if(header('Version')!==String(history.length)||history.length>=100)return fail('RECHECK');
  if(mode==='approve'&&(!independent||header('Original')!==match.original||header('Print')!==match.print))return fail('INDEPENDENT_CHECK');
  const next={history:[...history,{actor,mode,at:Date.now()}]};
  const k=prefix+'rights.'+suffix;
  const result=prior?await db.prepare('UPDATE app_settings SET setting_value=?,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE setting_key=? AND is_public=0 AND setting_value=?')
    .bind(JSON.stringify(next),actor,k,JSON.stringify(prior)).run():
   await db.prepare('INSERT INTO app_settings(setting_key,setting_value,is_public,updated_by_user_id,updated_at) VALUES(?,?,0,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO NOTHING')
    .bind(k,JSON.stringify(next),actor).run();
  if(result.meta?.changes!==1)return fail('RECHECK');
  history.push(next.history.at(-1));
 }
 return reply({...ready,independent,version:history.length,history:history.map(({mode,at})=>({mode,at})),
  rights:ready.original&&ready.print?(history.at(-1)?.mode||'pending'):'incomplete',routingApproved:false});
}
