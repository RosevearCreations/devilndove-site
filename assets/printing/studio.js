import {mountCreationReview} from './creation.js?v=3';
import {mountReceipt} from './receipt.js';
import {mountAllocation} from './allocation.js?v=2';
import {mountIntakeReview} from './intake-review.js';
import {mountFunding} from './funding.js?v=2';
import {mountCommitment} from './commitment.js?v=2';
import {mountCases} from './cases.js';
import {mountArchive} from './archive.js';
import {mountPersonalization} from './personalize.js';
import {mountTracking} from './tracking.js';
import {mountMapping} from './mapping.js';
import {mountQueue,capacityPanel,orderPanel} from './queue.js';
import {mountProof} from './proof.js?v=4';
import {mountShipments} from './shipments.js';
const types={shirt:'T-shirt',sweatshirt:'Sweatshirt',canvas:'Canvas',mug:'Mug',hoodie:'Hoodie',hat:'Hat',tumbler:'Tumbler',poster:'Poster',sticker:'Sticker',decal:'Decal',tile:'Tile',gift:'Personalized gift'};
const messages={READY:'Ready for a private draft',CREATED:'Private draft saved',EXISTS:'Already saved',CONFLICT:'Different draft saved. Choose a new revision.',RETRY:'Save failed. Review and retry.',RELOAD:'Concurrent change. Load saved drafts.',CHECK_VARIANT:'Sync a current variant below.',INVALID:'Check the fields. Use short labels and whole pixel positions.'};
const cash=value=>value===''?null:Math.round(Number(value)*100);
const el=id=>document.getElementById(id);
const text=(parent,tag,value)=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node};
export function mount(api){
 const host=el('studio');
 host.innerHTML=`<section><h2>Custom printing studio</h2>
 <p>Choose a design and tick the products to plan. Drafts are private and cannot be ordered or published. Each revision preserves the previous selections.</p>
 <fieldset id="draftFields"><div class="row">
 <label>Design<select id="mate"><option value="">Workshop design</option></select></label>
 <label>Design ID<input id="design" placeholder="maple-leaf" maxlength="48"></label>
 <label>Revision<input id="rev" placeholder="r1" maxlength="48"></label></div>
 <small>Use letters, numbers and hyphens. A design ID refers to your own artwork. Use the separate archive controls to store files.</small>
 <div class="row"><button class="secondary" id="loadDraft">Load saved drafts</button>
 <label>Copy selections from revision<input id="fromRev" placeholder="r1" maxlength="48"></label>
 <button class="secondary" id="copyDraft">Copy selections</button></div>
 <img id="designPreview" hidden alt=""><p id="artNote"></p>
 <h3>Products</h3><div id="choices"></div>
 <div id="configs"></div>
 <div class="row"><button id="reviewBatch">Review selections</button><button id="saveBatch" disabled>Save private drafts</button></div>
 </fieldset><div role="status" id="draftStatus"></div></section>
 <section><h2>Save a Printify selection</h2>
 <p>Find a product, then choose its provider and variants. You can also enter known IDs in the catalogue form below. Sync saves only those variants for draft planning. Missing items go on hold. Verify shipping, stock and currency separately.</p>
 <button id="browse">Browse Printify</button><div id="finder"></div>
 <button id="syncSelection">Sync selected variants</button><div role="status" id="syncResult"></div></section>`;
 mountShipments(host);
 const post=data=>api({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 mountProof(host,post,types);
 mountPersonalization(host,types);
 mountQueue(host,post,types);
 capacityPanel(host,post,types);
 orderPanel(host,post);
 mountMapping(host,post,types);
 mountCreationReview(host,post,types);
 mountArchive(host,types);
 mountCommitment(host,post);
 mountAllocation(host,post);
 mountFunding(host,post);
 mountIntakeReview(host);
 mountCases(host,post);
 mountTracking(host,post);
 mountReceipt(host,post);
 const fields=el('draftFields'),out=el('draftStatus'),save=el('saveBatch');
 const designs=new Map(),cards=new Map();
 let reviewed='',eligible=[];
 const reset=()=>{save.disabled=true;reviewed='';out.replaceChildren()};
 fields.addEventListener('input',reset);
 const normalize=id=>el(id).value.trim().toLowerCase();
 function defaults(type){
  const d=designs.get(el('mate').value);
  return {colour:d?.[type]?.name||'',area:type==='canvas'||type==='tile'?'Full surface':'Front',
   mockup:d?.[type+'_background']?.replaceAll('_',' ')||'',route:'workshop',x:0,y:0};
 }
 function setup(type,values=defaults(type)){
  const {card,box}=cards.get(type);
  card.hidden=!box.checked;
  if(!box.checked)return;
  card.innerHTML=`<h3>${types[type]}</h3><div class="row">
  <label>Colour<input name="colour" maxlength="60"></label><label>Size<input name="size" maxlength="60"></label>
  <label>Production<select name="route"><option value="workshop">Workshop</option><option value="printify">Printify</option></select></label>
  <label>Synced variant<input name="variant" placeholder="Paste saved key"></label></div>
  <div class="row"><label>Print area<input name="area" maxlength="60"></label><label>Left (px)<input name="x" type="number" min="0" max="100000"></label>
  <label>Top (px)<input name="y" type="number" min="0" max="100000"></label><label>Mockup reference<input name="mockup" maxlength="60"></label></div>
  <div class="row"><label>Estimated cost (CAD)<input name="cost" type="number" step=".01" min="0"></label>
  <label>Retail (CAD)<input name="price" type="number" step=".01" min="0"></label></div><output class="estimate"></output>`;
  const input=k=>card.querySelector('[name="'+k+'"]');
  for(const [k,v] of Object.entries(values))if(k!=='type'&&input(k))input(k).value=v==null?'':['cost','price'].includes(k)?(v/100).toFixed(2):v;
  card.oninput=()=>{
   input('variant').disabled=input('route').value!=='printify';
   const cost=cash(input('cost').value),price=cash(input('price').value);
   card.querySelector('output').textContent=price&&cost?'Estimated difference before fees and taxes · CAD '+((price-cost)/100).toFixed(2)+' ('+((price-cost)*100/price).toFixed(1)+'%)':'Enter both amounts to compare.';
  };
  card.oninput();
 }
 for(const [type,title] of Object.entries(types)){
  const label=text(el('choices'),'label',' '+title),box=document.createElement('input');
  box.type='checkbox';box.value=type;label.prepend(box);
  const card=text(el('configs'),'article','');card.hidden=true;
  cards.set(type,{card,box});box.onchange=()=>setup(type);
 }
 function restore(rows){
  for(const [type,{box}] of cards){
   const row=rows.find(r=>r.options.type===type);
   box.checked=!!row;setup(type,row?.options);
  }
 }
 el('mate').onchange=()=>{
  reset();restore([]);
  const d=designs.get(el('mate').value);
  el('design').value=d?.id||'';el('design').readOnly=!!d;
  const image=el('designPreview');image.hidden=true;image.removeAttribute('src');
  el('artNote').textContent=d?'Character reference only. Confirm artwork and placement for this revision.':'';
  if(d){image.alt=d.name;image.onload=()=>image.hidden=false;image.onerror=()=>image.hidden=true;image.src=d.url}
 };
 async function references(){
  const get=async url=>{const r=await fetch(url,{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error();return r.json()};
  const data=await get('/api/admin/dovlin-readiness-744?jewellery=1');
  if(!data.ok)return;
  const cat=await get('/dovlin/data/mates_24_product_cards.json');
  for(const d of cat.characters){
   const file=String(d.number).padStart(2,'0')+'_'+d.id.replaceAll('-','_')+'_portrait.webp';
   for(const project of data.projects){
    const art=project.assets.find(a=>a.filename.toLowerCase()===file);
    if(!art)continue;
    d.url='/api/admin/dovlin-readiness-744?project='+Number(project.project_id)+'&mate_asset='+Number(art.asset_id);
    designs.set(d.id,d);el('mate').add(new Option('Dovlin · '+d.name,d.id));break;
   }
  }
 }
 references().catch(()=>{el('artNote').textContent='Private character references unavailable. Workshop designs are still available.'});
 async function run(action){
  const design=normalize('design'),revision=normalize('rev'),from=normalize('fromRev');
  const slug=v=>/^[a-z0-9][a-z0-9-]{0,47}$/.test(v);
  if(!slug(design)||!slug(revision)||action==='copy'&&(!slug(from)||from===revision)){
   out.textContent='Enter a design ID and revision. Copy from a different revision.';return;
  }
  fields.disabled=true;
  try{
   if(action==='copy'||action==='load'){
    reset();
    const {drafts}=await post({action:'load',design,revision:action==='copy'?from:revision});
    if(drafts.length)restore(drafts);
    out.textContent=drafts.length?drafts.length+' selections loaded. Untick any to omit them.':'No saved drafts found. Current choices unchanged.';
    return;
   }
   const items=[];
   for(const [type,{box,card}] of cards){
    if(!box.checked)continue;
    const item={type};
    for(const field of card.querySelectorAll('[name]')){
     if(!field.validity.valid){out.textContent='Check the numbers for '+types[type];return}
     const k=field.name,v=field.value.trim();
     item[k]=['price','cost'].includes(k)?cash(v):['x','y'].includes(k)?Number(v):v;
    }
    if(item.route==='workshop')item.variant='';
    items.push(item);
   }
   if(!items.length){out.textContent='Tick at least one product.';return}
   const batch={design,revision,items},key=JSON.stringify(batch);
   if(action==='create'&&key!==reviewed){reset();out.textContent='Review your changes first.';return}
   if(action==='create')batch.items=items.filter(i=>eligible.includes(i.type));
   reset();out.textContent='Checking selections…';
   const {results}=await post({action,...batch});
   out.replaceChildren();
   const count=results.filter(r=>r.status==='READY').length;
   text(out,'strong',design+' · '+revision+' · '+items.length+' selected');
   for(const r of results)text(out,'p',[types[r.type],messages[r.status],...r.holds||[]].join(' · '));
   if(action==='review'&&count){eligible=results.filter(r=>r.status==='READY').map(r=>r.type);reviewed=key;save.textContent='Save '+count+' eligible private draft'+(count===1?'':'s');save.disabled=false}
  }catch{reset();out.textContent='Unable to confirm results. Load saved drafts before retrying.'}
  finally{fields.disabled=false}
 }
 for(const [id,action] of Object.entries({loadDraft:'load',copyDraft:'copy',reviewBatch:'review',saveBatch:'create'}))el(id).onclick=()=>run(action);
 const finder=el('finder');
 const status=text(finder,'p','');status.setAttribute('role','status');
 const levels=['Product','Print provider','In-stock variants'].map(title=>{
  const wrap=text(finder,'div','');wrap.hidden=true;
  const label=text(wrap,'label',title),select=text(label,'select','');
  return {wrap,select};
 });
 let request=0;
 async function browse(level){
  const current=++request;
  const params={action:'catalogue'};
  if(level>0)params.blueprint=Number(levels[0].select.value);
  if(level>1)params.provider=Number(levels[1].select.value);
  for(const {wrap,select} of levels.slice(level)){wrap.hidden=true;select.replaceChildren()}
  el('blueprint').value=params.blueprint||'';
  el('provider').value=params.provider||'';
  el('variants').value='';
  status.textContent='Reading Printify catalogue…';
  try{
   if(level&&!levels[level-1].select.value){status.textContent='Choose an option.';return}
   const {choices}=await post(params);
   if(current!==request)return;
   if(!choices.length){status.textContent='No matches available.';return}
   const {select,wrap}=levels[level];
   if(level!==2)select.add(new Option('Choose…',''));
   else{select.multiple=true;select.size=Math.min(8,Math.max(3,choices.length))}
   for(const c of choices.sort((a,b)=>a.title.localeCompare(b.title)))select.add(new Option(c.title+' · '+c.id,c.id));
   wrap.hidden=false;
   status.textContent=level===2?'Choose up to 50 variants. Use Ctrl or Command to select several.':'Choose an option to continue.';
   select.onchange=()=>{
    if(level<2){browse(level+1);return}
    el('variants').value=Array.from(select.selectedOptions,o=>o.value).join(', ');
   };
  }catch{if(current===request)status.textContent='Catalogue unavailable. Check the shop, read permissions or rate limit.'}
 }
 el('browse').onclick=()=>browse(0);
 el('lookup').addEventListener('input',()=>{
  ++request;for(const {wrap} of levels)wrap.hidden=true;status.textContent='Using manually entered IDs.';
 });
 el('syncSelection').onclick=async e=>{
  const btn=e.currentTarget,result=el('syncResult');
  if(!el('lookup').reportValidity())return;
  const values=el('variants').value.split(',').map(v=>v.trim());
  if(!values.every(v=>/^[1-9]\d*$/.test(v))){result.textContent='Use comma-separated numeric IDs.';return}
  btn.disabled=true;reset();result.textContent='Reading selected variants…';
  try{
   const {records}=await post({action:'sync',blueprint:Number(el('blueprint').value),provider:Number(el('provider').value),selected:values.map(Number)});
   result.replaceChildren();
   for(const record of records){
    if(record.error){text(result,'p',record.key+' · Sync failed. Recheck.');continue}
    const r=record.row;
    const article=text(result,'article','');
    text(article,'strong',r.title||'Unavailable');
    text(article,'p',r.key+' · '+r.status+' · Revision '+r.revision+' · '+new Date(r.observedAt).toLocaleString());
    const rate=record.shipping;
    text(article,'p',rate?'Canada · '+rate.currency+' '+(rate.first/100).toFixed(2)+' first, '+(rate.additional/100).toFixed(2)+' additional · estimate only':'Canadian shipping unverified · on hold');
    if(r.status==='STAGED'){
     const areas=record.areas||[];
     const areaChoice=text(article,'select','');areaChoice.setAttribute('aria-label','Print position for '+r.key);
     areaChoice.add(new Option(areas.length?'Choose supplier print position':'Supplier print area unavailable',''));
     for(const a of areas)areaChoice.add(new Option(a.position+' · '+a.decoration+' · '+a.width+' × '+a.height+' px',a.position));
     const select=text(article,'select','');select.setAttribute('aria-label','Product for '+r.key);
     for(const [k,v] of Object.entries(types))select.add(new Option(v,k));
     text(article,'button','Use for product').onclick=()=>{
      if(fields.disabled)return;
      reset();const type=select.value,{box,card}=cards.get(type);
      if(!box.checked){box.checked=true;setup(type)}
      card.querySelector('[name=route]').value='printify';card.querySelector('[name=variant]').value=r.key;card.querySelector('[name=area]').value=areaChoice.value;
      card.oninput();card.scrollIntoView({block:'center'});
     };
    }
    const details=text(article,'details','');text(details,'summary','Recent catalogue changes');
    for(const h of record.history)text(details,'p',[new Date(h.at).toLocaleString(),h.status,h.title].join(' · '));
   }
  }catch{result.textContent='Sync unconfirmed. Check the shop connection and selected IDs before retrying.'}
  finally{btn.disabled=false}
 };
}
