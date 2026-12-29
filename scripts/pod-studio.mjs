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
   if(prior&&row.revision===prior.row.revision&&JSON.stringify(prior.shipping)!==JSON.stringify(shipping))row.revision++;
   if(row.revision!==prior?.row.revision)history.push({at:row.observedAt,actor,status:row.status,title:row.title,revision:row.revision,shipping});
   const record={row,history:history.slice(-10),shipping,currency:shipping?.currency||null,availability:row.status==='STAGED'?'LISTED_IN_STOCK':'HOLD',actor};
   results.push(await write(db,key,record,actor,prior)?record:{key:candidate.key,error:'REFRESH_CONFLICT'});
  }catch{results.push({key:candidate.key,error:'RECHECK'});}
 }
 return results;
}
function valid(item){
 return exact(item,'area colour cost mockup price route size type variant x y')&&
  [item.area,item.colour,item.size,item.mockup].every(label)&&money(item.cost)&&money(item.price)&&
  [item.x,item.y].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000)&&
  (item.route==='workshop'?item.variant==='':item.route==='printify'&&typeof item.variant==='string'&&/^printify(\/[1-9]\d{0,15}){4}$/.test(item.variant));
}
export async function studio(db,actor,input,reply){
 const {action,design,revision,items}=input;
 if(!slug(design)||!slug(revision))return reply({error:'DESIGN'},400);
 const group='draft.'+design+'.'+revision+'.';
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

