import {archive} from '../../../scripts/pod-vault.mjs';
import {studio,saveSelection} from '../../../scripts/pod-studio.mjs';
import {getDb,getAdminUserFromRequest} from '../_lib/adminAudit.js';
import {printifyReader} from '../../../scripts/pod-printify.mjs';

const reply=(fields,status=200)=>Response.json({...fields,dispatchAllowed:false},{
 status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
});
const id=n=>Number.isSafeInteger(n)&&n>0;
const errors=new Set(['CONFIG_REQUIRED','DUPLICATE_NAME','WRONG_CHANNEL','SHOP_MISMATCH','ACCESS_DENIED','RATE_LIMITED',
 'TRANSPORT_UNAVAILABLE','READ_FAILED','INVALID_RESPONSE','INVALID_VARIANT']);

export async function onRequest({request,env}){
 if(!['GET','POST'].includes(request.method))return reply({error:'METHOD'},405);
 const admin=await getAdminUserFromRequest(request,env);
 if(!admin)return reply({error:'ADMIN_REQUIRED'},403);
 const tokenPresent=!!env.PRINTIFY_API_TOKEN;
 const shopPresent=!!(env.PRINTIFY_SHOP_ID||env.PRINTIFY_SHOP_NAME?.trim());
 const enabled=env.PRINTIFY_READ_ENABLED==='true'&&tokenPresent&&shopPresent;
 if(request.method==='GET')return reply({tokenPresent,shopPresent,enabled});
 if(request.headers.get('Content-Type')==='application/octet-stream'&&request.headers.get('Origin')===new URL(request.url).origin){
  try{return await archive(getDb(env),env.CAIP_PRIVATE_MEDIA_BUCKET,admin.user_id,request,reply)}catch{return reply({error:'ARCHIVE_FAILED'},503)}
 }
 if(request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')!=='application/json')return reply({error:'ORIGIN_OR_FORMAT'},403);

 // Discovery or selection only. Never accept an arbitrary provider URL, job or credentials.
 const length=Number(request.headers.get('Content-Length'));
 if(!id(length)||length>16384)return reply({error:'SIZE'},413);
 let input;
 try{input=await request.json()}catch{return reply({error:'JSON'},400)}
 if(['load','review','create','proof','inspect','estimate','queue','capacity','orderCheck','mapping','tracking','cases','caseReview','commitment'].includes(input?.action)){
  try{return await studio(getDb(env),admin.user_id,input,reply)}
  catch{return reply({error:'DRAFT_UNAVAILABLE'},503)}
 }
 if(!enabled)return reply({error:'READ_DISABLED'},409);
 const browse=input?.action==='catalogue';
 const sync=input?.action==='sync';
 if(sync)delete input.action;
 const {blueprint,provider,selected}=input||{};
 const discover=input?.action==='discover'&&Object.keys(input).length===1;
 if(browse&&(!['action','action blueprint','action blueprint provider'].includes(Object.keys(input).sort().join(' '))||
    ('blueprint' in input&&!id(blueprint))||('provider' in input&&!id(provider))))return reply({error:'SELECTION'},400);
 if(!discover&&!browse&&(!id(blueprint)||!id(provider)||!Array.isArray(selected)||!selected.length||selected.length>50||
    !selected.every(id)||new Set(selected).size!==selected.length||
    Object.keys(input).length!==3))return reply({error:'SELECTION'},400);
 try{
  const reader=printifyReader(env,fetch);
  const {shopId}=await reader.verifyShop();
  if(discover)return reply({shopId,channel:'custom_integration'});
  if(browse&&!provider)return reply({choices:await reader.listChoices(blueprint)});
  const rows=await reader.selectedVariants(blueprint,provider,sync||browse);
  if(browse)return reply({choices:rows.map(v=>({id:v.variantId,title:v.title}))});
  const variants=rows.filter(v=>selected.includes(v.variantId));
  const snapshot={shopId,blueprint,provider,selected,variants,observedAt:Date.now(),complete:true};
  if(sync){
   let rates=new Map();
   try{if(variants.length)rates=await reader.canada(blueprint,provider,selected)}catch{/* Leave unverified shipping on hold. */}
   return reply({records:await saveSelection(getDb(env),admin.user_id,snapshot,rates)});
  }
  return reply({snapshot});
 }catch(e){
  return reply({error:errors.has(e.message)?e.message:'READ_FAILED'},502);
 }
}
