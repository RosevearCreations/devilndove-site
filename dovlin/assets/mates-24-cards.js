/* Dovlin 24 mates: read-only collection, one card per character, exact owner-authored stories and product locks. No SKU, inventory, pricing or publishing writes. */
(()=>{'use strict';
const DATA='/dovlin/data/mates_24_product_cards.json';
const MATE_PRODUCTS=[['Key_Fob','Paracord key fob'],['Bracelet','Paracord bracelet'],['Lanyard','Paracord lanyard'],['MDF_Keychain','MDF keychain'],['White_Sublimation_Tee','White sublimation T-shirt'],['Black_DTF_Tee','Black DTF T-shirt'],['Tumbler','Tumbler'],['Metal_Sign','Metal wall sign']];
const OTHER_PRODUCTS=["Mug","Sweatshirt","Hoodie","Hat","Sticker","Decal","Poster","Earrings","Necklace","Ring","Charm","Patch"].map(kind=>[kind,kind]);
const PRIVATE_API='/api/admin/dovlin-readiness-744';
let privateImages=null,ringProject=null;
function mateFilename(c,kind){return String(c.number).padStart(2,'0')+'_'+c.id.replaceAll('-','_')+'_'+kind+'.webp';}
function buildPrivateImages(cat,projects){
 const expected=new Map(cat.characters.flatMap(c=>['Portrait',...MATE_PRODUCTS.concat(OTHER_PRODUCTS).map(([k])=>k)].map(k=>[mateFilename(c,k).toLowerCase(),[c.id,k]])));
 const result=new Map(),identities=new Map();
 for(const project of projects)for(const item of project.assets||[]){
  const match=expected.get(String(item.filename||'').toLowerCase());
  const pid=Number(project.project_id),aid=Number(item.asset_id);
  if(!match||!Number.isSafeInteger(pid)||pid<1||!Number.isSafeInteger(aid)||aid<1)continue;
  const key=match.join(':');
  const url=PRIVATE_API+'?project='+pid+'&mate_asset='+aid;
  if(identities.has(url)&&identities.get(url)!==key){result.set(identities.get(url),null);result.set(key,null);continue;}
  identities.set(url,key);
  if(!result.has(key))result.set(key,url);
  else if(result.get(key)!==url)result.set(key,null);
 }
 return result;
}
function imageFor(c,kind){return privateImages?.get(c.id+':'+kind);}
function ambiguous(c,kind){return imageFor(c,kind)===null;}
function addProducts(card,c){
 if(!privateImages)return;
 const body=card.querySelector('.dov24-body'),details=$('details','dov24-products');
 const products=MATE_PRODUCTS.concat(OTHER_PRODUCTS.filter(([kind])=>imageFor(c,kind)||ambiguous(c,kind)));
 const count=products.filter(([kind])=>imageFor(c,kind)).length;
 details.open=true;
 const summary=$('summary','','Matching products · '+count+' / '+products.length);
 summary.setAttribute('aria-label',c.name+' matching products, '+count+' of '+products.length);
 details.append(summary);
 const grid=$('div','dov24-product-grid');details.append(grid);
  for(const [kind,label] of products){
   const figure=$('figure','dov24-product'),url=imageFor(c,kind),caption=$('figcaption','',label);
   if(url){
    const a=$('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label','Open '+c.name+' '+label+' full artwork');
    const img=$('img');img.alt=c.name+' — '+label+' design concept';img.loading='lazy';img.decoding='async';img.src=url;
    img.addEventListener('error',()=>{a.replaceWith($('span','dov24-product-missing','Artwork unavailable'));},{once:true});
    a.append(img);figure.append(a);
   }else figure.append($('span','dov24-product-missing',ambiguous(c,kind)?'Artwork conflict · review required':'Artwork pending'));
   figure.append(caption);grid.append(figure);
  }
 body.append(details);
}
function portraitFor(c){
 return privateImages ? imageFor(c,'Portrait') : '/dovlin/'+c.display_art;
}
function updateArchive(cat){
 const grid=document.getElementById('galleryGrid');if(!grid||!privateImages)return;
 const aliases={'Original':'Original Crimson','Midnight':'Midnight Eclipse','Frost':'Frost Dove','Emerald':'Emerald Treasure','Pink':'Rose Quartz'};
 const byName=new Map(cat.characters.map(c=>[c.name,c]));
 const refresh=()=>{for(const card of grid.querySelectorAll('.card')){
   const name=card.querySelector('h2')?.textContent,character=byName.get(aliases[name]||name);
   const image=card.querySelector('img'),url=character&&imageFor(character,'Portrait');
   if(!image||!url||image.dataset.revisedPortrait)continue;
   image.dataset.revisedPortrait='1';
   image.addEventListener('error',()=>{image.replaceWith($('span','','Private portrait unavailable'));},{once:true});
   image.src=url;image.alt=character.name+' — revised full-body private concept; original artwork retained in View evidence';
 }};
 refresh();new MutationObserver(refresh).observe(grid,{childList:true});
}
async function loadPrivateProducts(cat){
 try{
  const response=await fetch(PRIVATE_API+'?jewellery=1',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  if(!response.ok)return;
  const result=await response.json();if(!result.ok||!Array.isArray(result.projects))return;
  ringProject=result.projects.find(p=>p.rings?.length);
  privateImages=buildPrivateImages(cat,result.projects);
 }catch{/* Public/anonymous visitors never receive private artwork or identifiers. */}
}

const $=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!==undefined)e.textContent=String(txt);return e};
const bgName=(catalog,id)=>catalog.background_names?.[id]||id.replace(/^[CT][0-9]+_/,'').replaceAll('_',' ');
function lock(label,name,hex){const row=$('div','dov24-lock');row.append($('dt','',label));const sw=$('span',hex?'swatch':'no-swatch');if(hex)sw.style.backgroundColor=hex;row.append(sw);row.append($('dd','',name));return row;}
// Private preview mask only. Keep the same protected img source and original lightbox.
const masks=new Map();
function revealBackground(img){
 if(!img.naturalWidth||img.naturalWidth!==img.naturalHeight)return;
 let mask=masks.get(img.src);
 if(!mask){
  const n=Math.min(512,img.naturalWidth),canvas=$('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0,n,n);
  const pixels=ctx.getImageData(0,0,n,n),d=pixels.data;
  // Only matte the warm paper used for this portrait series.
  const paper=i=>Math.max(Math.abs(d[i]-253),Math.abs(d[i+1]-246),Math.abs(d[i+2]-237),
   Math.abs(d[i]-d[i+2]-16)*1.4);
  if(![0,n-1,n*n-n,n*n-1].every(k=>d[k*4+3]===255&&paper(k*4)<11))return;
  const alpha=new Uint8ClampedArray(n*n);
  for(let k=0;k<alpha.length;k++){
   const i=k*4,x=(k%n)/n,y=Math.floor(k/n)/n;
   // Protect both eyes, highlights and muzzle. Allow enclosed wing gaps.
   if(x>.32&&x<.68&&y>.19&&y<.5)alpha[k]=255;
   else if(y>.875&&x>.435&&x<.56&&d[i+2]>90&&d[i]-d[i+2]<65)
    alpha[k]=(235-d[i+1])*0.9;
   else alpha[k]=(paper(i)-8)*30;
  }
  // Restore tiny enclosed highlights on horns, claws and jewellery.
  const seen=new Uint8Array(n*n),queue=new Int32Array(n*n);
  for(let k=0;k<alpha.length;k++){
   if(seen[k]||alpha[k]===255)continue;
   let count=1;queue[0]=k;seen[k]=1;
   for(let p=0;p<count;p++){
    const m=queue[p];
    for(const q of [m%n?m-1:-1,m%n<n-1?m+1:-1,m-n,m+n])if(q>=0&&q<alpha.length&&alpha[q]<255&&!seen[q]){
     seen[q]=1;queue[count++]=q;
    }
   }
   if(count<n*n/3500)for(let p=0;p<count;p++)alpha[queue[p]]=255;
  }
  // Trim the light fringe at the edge, especially around dark wings.
  const edge=alpha.slice();
  for(let k=n;k<alpha.length-n;k++){
   const rate=d[k*4+1]<210?0.65:1;
   const low=Math.min(k%n?alpha[k-1]:alpha[k],k%n<n-1?alpha[k+1]:alpha[k],alpha[k-n],alpha[k+n]);
   if(low<alpha[k])edge[k]=alpha[k]*(1-rate)+low*rate;
  }
  for(let k=0;k<alpha.length;k++){
   const i=k*4;
   d[i]=d[i+1]=d[i+2]=0;
   d[i+3]=(4*edge[k]+(k%n?edge[k-1]:edge[k])+(k%n<n-1?edge[k+1]:edge[k])+(k>=n?edge[k-n]:edge[k])+(k+n<edge.length?edge[k+n]:edge[k]))/8;
  }
  ctx.putImageData(pixels,0,0);
  mask='url('+canvas.toDataURL()+')';
  masks.set(img.src,mask);
 }
 img.style.maskImage=mask;
 img.classList.add('dov24-cutout');
}
function productPreview(c, kind, cat){
 const id=c[kind+'_background'];
 const title=kind==='tile'?'Tile':'Canvas';
 const frame=$('figure','dov24-proof');
 const stage=$('div','dov24-stage dov24-'+kind);
 const caption=$('figcaption','',title+' · '+bgName(cat,id));
 const layers=[$('img'),$('img')];
 const sources=['/dovlin/assets/proofs/'+id+'.webp',portraitFor(c)];
 if(privateImages)stage.classList.add('dov24-revised');
 let loaded=0;
 const unavailable=()=>stage.replaceChildren($('span','',ambiguous(c,'Portrait')?'Portrait conflict · review required':'Preview unavailable'));
 layers.forEach((image,i)=>{
   image.alt=i?c.name+' on '+bgName(cat,id)+(c.art_quality==='provisional_match'?' (provisional)':''):'';
   image.loading='lazy';
   image.onload=()=>{if(i&&privateImages)try{revealBackground(image)}catch{/* Keep the original private preview. */}if(++loaded===2)stage.classList.add('ready')};
   image.onerror=unavailable;
   if(!sources[i])return unavailable();
   image.src=sources[i];
   stage.append(image);
 });
 frame.append(stage,caption);
 return frame;
}
function figure(c,mode,cat){
 const a=$('article','dov24-card');a.id='mate-'+c.id;
 const media=$('div','dov24-art');const img=$('img');const portrait=portraitFor(c);if(portrait)img.src=portrait;img.loading='lazy';img.decoding='async';img.width=420;img.height=485;img.alt=c.name+' — seated Dovlin concept with wings, horns, gold dove and maple-leaf tail';img.setAttribute('role','button');img.tabIndex=0;img.dataset.full=img.src;img.setAttribute('aria-label','Open '+c.name+' Dovlin concept artwork');media.append(img);
 const lab=$('small','',c.art_quality==='provisional_match'?'Provisional artwork':'Concept artwork');media.append(lab);
 if(privateImages){
  lab.textContent='Revised private concept';
  img.addEventListener('load',()=>{try{revealBackground(img)}catch{/* Original portrait remains intact. */}},{once:true});
  const missing=()=>media.replaceChildren($('span','dov24-missing',ambiguous(c,'Portrait')?'Portrait conflict · review required':'Private portrait unavailable'));
  if(!portrait)missing();else img.addEventListener('error',missing,{once:true});
 }
 const body=$('div','dov24-body');body.append($('span','dov24-num','Mate '+String(c.number).padStart(2,'0')+' / 24'));body.append($('h3','',c.name));body.append($('p','dov24-subtitle',c.subtitle));body.append($('p','dov24-story',c.story));
 const locks=$('dl','dov24-locks');locks.append(lock('T-shirt',c.shirt.name,c.shirt.hex),lock('Sweatshirt',c.sweatshirt.name,c.sweatshirt.hex),lock('Mug',c.mug.name,c.mug.hex));body.append(locks);
 const proofs=$('div','dov24-proofs');
 proofs.append(productPreview(c,'tile',cat),productPreview(c,'canvas',cat));
 body.append(proofs);
 body.append($('p','dov24-note',c.art_quality==='provisional_match'?'Provisional match. Artwork and colours await review. Concept only.':'Concept only. Supplier colours, print proofs and SKUs await confirmation.'));
 a.append(media,body);addProducts(a,c);return a;
}
function renderCards(host,cat,mode){
 host.replaceChildren();host.classList.add('dov24-grid');host.setAttribute('aria-label','Twenty-four Dovlin character and product-colour cards');
 const f=document.createDocumentFragment();for(const c of cat.characters)f.append(figure(c,mode,cat));host.append(f);
}
function intro(cat){const d=$('div','dov24-header');d.append($('h2','',cat.collection));d.append($('p','',cat.intro));d.append($('p','',cat.body));d.append($('p','',cat.tagline+' '+cat.byline));return d;}
function wishlist(cat){
 const old=document.getElementById('collector-club');if(!old)return;
 const section=$('section','section alt');section.id='collector-club';section.setAttribute('aria-labelledby','collectorClubHeading');
 const wrap=$('div','wrap'),header=$('div','dov24-header'),h=$('h2','', 'Our favourite Dovlin mates');h.id='collectorClubHeading';
 header.append(h,$('p','', 'Choose any of the 24 characters and save or restore a personal concept wish list. No accounts, orders, reservations or stock are created.'));wrap.append(header);
 const grid=$('div','dov24-wishlist');grid.id='collectorChoices';
 for(const c of cat.characters){const label=$('label'),input=$('input');input.type='checkbox';input.value=c.id;label.append(input,document.createTextNode(c.name));grid.append(label)}wrap.append(grid);
 const actions=$('div','dov24-actions'),download=$('button','', 'Save wish list (.json)'),clear=$('button','', 'Clear choices'),restore=$('input');download.id='collectorSavePortable';clear.id='collectorClear';restore.id='collectorImport';restore.type='file';restore.accept='.json,application/json';restore.setAttribute('aria-label','Restore a saved Dovlin concept list');download.type=clear.type='button';download.disabled=true;actions.append(download,clear,restore);wrap.append(actions);
 const msg=$('p','', 'Selections stay in this browser page and are not uploaded.');msg.id='collectorImportStatus';msg.setAttribute('role','status');wrap.append(msg);
 const summary=$('p');summary.id='collectorSummary';summary.setAttribute('role','status');wrap.append(summary);
 const refresh=()=>{const n=grid.querySelectorAll('input:checked').length;download.disabled=!n;summary.textContent=n+' of 24 Dovlins selected — concepts only.'};
 grid.addEventListener('change',refresh);
 clear.addEventListener('click',()=>{grid.querySelectorAll('input').forEach(x=>x.checked=false);restore.value='';refresh();msg.textContent='All concept selections cleared.'});
 download.addEventListener('click',()=>{const ids=[...grid.querySelectorAll('input:checked')].map(x=>x.value);if(!ids.length){msg.textContent='Please select at least one Dovlin.';return;}const blob=new Blob([JSON.stringify({schema:'dovlin-concept-list-v1',collection:'dovlin-and-mates',edition_ids:ids},null,2)],{type:'application/json'});const u=URL.createObjectURL(blob);const a=$('a');a.href=u;a.download='Dovlin-24-concept-wish-list.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),500);msg.textContent=ids.length+' Dovlin concepts saved locally. No order created.'});
 restore.addEventListener('change',async()=>{const file=restore.files?.[0];if(!file)return;try{if(file.size>8192)throw Error('File too large');const input=JSON.parse(await file.text());const valid=new Set(cat.characters.map(x=>x.id));if(!input||Object.keys(input).sort().join(',')!=='collection,edition_ids,schema'||input.schema!=='dovlin-concept-list-v1'||input.collection!=='dovlin-and-mates'||!Array.isArray(input.edition_ids)||input.edition_ids.length>24||input.edition_ids.length!==new Set(input.edition_ids).size||input.edition_ids.some(x=>!valid.has(x)))throw Error('Invalid list');const ids=new Set(input.edition_ids);grid.querySelectorAll('input').forEach(x=>x.checked=ids.has(x.value));refresh();msg.textContent='Private Dovlin concept list restored. No information was uploaded.';}catch(e){msg.textContent='List not restored; current choices unchanged.'}finally{restore.value=''}});
 section.append(wrap);old.replaceWith(section);refresh();
}
function publicPage(cat){
 const h=document.querySelector('#plush .intro-row');if(h){const p=h.querySelector('p');if(p)p.textContent='24 unique personalities, each with a complete story and a single product-colour and background choice. Artwork remains conceptual until our samples are approved.';const n=h.querySelector('h2');if(n)n.textContent='Meet all 24 Dovlin mates';}
 const grid=document.getElementById('plush-grid');if(grid){grid.classList.remove('cardgrid');renderCards(grid,cat,'public')}
 const colour=document.getElementById('colour-lab');if(colour){const h=colour.querySelector('h2');if(h)h.textContent='Original colour studies archive';const p=colour.querySelector('p.lead');if(p)p.textContent='Earlier sheets are retained as historical artwork. The 24 character cards above are the named collection reference; some older colour samples are approximate.'}
 const meta=document.querySelector('meta[name="description"]');if(meta)meta.content='Meet all 24 Dovlin mates: personal stories, distinctive colourways and proposed shirt, mug, tile and canvas combinations. Product proofs pending.';
 wishlist(cat);
}
function galleryPage(cat){
 const main=document.getElementById('main');if(!main)return;
 const shell=$('section','dov24-wrap');shell.id='dovlin-character-cards';shell.append(intro(cat));const grid=$('div');shell.append(grid);renderCards(grid,cat,'gallery');
 const sep=$('p','dov24-note','The source/material evidence gallery below is retained separately. Character stories and mockup colour locks do not constitute physical-product approval.');
 shell.append(sep);const existing=main.querySelector('section');main.insertBefore(shell,existing||main.firstChild);
}
function adminPage(cat){
 const main=document.getElementById('main');if(!main)return;const shell=$('section','dov24-wrap dov24-admin');shell.id='owner-dovlin-24-card-preview';shell.append(intro(cat));if(!privateImages)shell.append($('p','dov24-note','Private evidence unavailable. Only historical concept artwork is shown.'));const grid=$('div');shell.append(grid);renderCards(grid,cat,'admin');const note=$('p','dov24-note','Reference only: these product and character cards do not modify the private maker evidence, original artwork fingerprints, material BOM, safety verification or production-release decisions.');shell.append(note);
 const old=main.querySelector('section.card');main.insertBefore(shell,old||main.firstChild);
}
function renderRings(){
 if(!ringProject)return;
 const anchor=document.querySelector('#privateJewellery,#workshop,#dovlin-character-cards');
 if(!anchor)return;
 const section=$('section','dov-rings');
 section.id='dovlin-rings';
 section.setAttribute('aria-labelledby','ring-heading');
 const heading=$('h2','','Dovlin™ Rings');
 heading.id='ring-heading';
 const grid=$('div','ring-grid');
 const status=$('p','','');status.setAttribute('role','status');
 section.append(heading,$('p','','Private design collection · Not for sale'),status,grid);
 const update=()=>{const cards=[...grid.children],ready=cards.filter(c=>c.dataset.artwork==='ready').length,held=cards.filter(c=>c.dataset.artwork==='unavailable').length;status.textContent='Artwork previews: '+ready+' / '+cards.length+' ready'+(held?' · '+held+' unavailable':'')+(ready+held<cards.length?' · Loading…':'');};
 const unavailable=(card,element)=>{card.dataset.artwork='unavailable';element.replaceWith($('p','','Ring artwork unavailable.'));update()};
 if(anchor.id==='dovlin-character-cards')anchor.after(section);
 else anchor.before(section);
 const nav=document.querySelector('nav[aria-label="Collection navigation"] .links, nav[aria-label="Administrator navigation"]');
 if(nav){const link=$('a','','Rings');link.href='#dovlin-rings';nav.append(link);}
 const src=id=>PRIVATE_API+'?project='+ringProject.project_id+'&mate_asset='+id;
 // Pixel bounds in the owner's 1536 × 1024 sheet. Exclude captions and workshop panels.
 const panels=[[32,387],[420,354],[775,354],[1130,374]];
 const sheet=new Image();
 const views=[];
 for(const ring of ringProject.rings){
  const card=$('article','ring-card');
  card.id='ring-'+ring.id;card.dataset.artwork='loading';
  if(ring.original){
   const image=$('img');
   image.alt=ring.name+' ring';
   image.onerror=()=>unavailable(card,image);
   image.onload=()=>{if(!image.naturalWidth||!image.naturalHeight)return unavailable(card,image);card.dataset.artwork='ready';update()};
   image.src=src(ring.original);
   card.append(image);
  }else{
   const canvas=$('canvas');
   canvas.width=392;canvas.height=240;
   canvas.setAttribute('role','img');
   canvas.setAttribute('aria-label',ring.name+' ring');
   views.push([card,canvas,panels[ring.index]]);
   card.append(canvas);
  }
  card.append($('small','',ring.id+' · US size '+ring.size),$('h3','',ring.name),$('p','',ring.metal),$('p','',ring.stone==='None'?'No gemstone':ring.stone));
  grid.append(card);
 }
 update();
 sheet.onerror=()=>{for(const [card,canvas] of views)unavailable(card,canvas);};
 sheet.onload=()=>{
  if(sheet.naturalWidth!==1536||sheet.naturalHeight!==1024)return sheet.onerror();
  for(const [card,canvas,panel] of views){
   try{
    if(!panel)throw Error('Unknown crop');
    const [x,width]=panel,ctx=canvas.getContext('2d');
    ctx.drawImage(sheet,x,130,width,236,(392-width)/2,2,width,236);
    const pixels=ctx.getImageData((392-width)/2,2,width,236).data;
    let first=-1,varied=false;
    for(let i=0;i<pixels.length;i+=4){if(!pixels[i+3])continue;if(first<0)first=i;else if(pixels[i]!==pixels[first]||pixels[i+1]!==pixels[first+1]||pixels[i+2]!==pixels[first+2]){varied=true;break;}}
    if(!varied)throw Error('Blank or uniform crop');
    card.dataset.artwork='ready';update();
   }catch{unavailable(card,canvas)}
  }
 };
 if(views.length)sheet.src=src(ringProject.ringSheet);
 if(location.hash==='#dovlin-rings')section.scrollIntoView();
}
function error(text){const where=document.getElementById('plush-grid')||document.getElementById('main');if(!where)return;const msg=$('p','dov24-error',text);where.prepend(msg);}
async function run(){try{const r=await fetch(DATA,{cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('HTTP '+r.status);const cat=await r.json();if(cat.schema_version!=='dovlin-24-character-cards-v1'||!Array.isArray(cat.characters)||cat.characters.length!==24||new Set(cat.characters.map(c=>c.id)).size!==24||new Set(cat.characters.map(c=>c.number)).size!==24||cat.characters.some(c=>!Number.isInteger(c.number)||c.number<1||c.number>24||typeof c.id!=='string'||!/^[a-z0-9-]+$/.test(c.id)))throw Error('Unexpected 24-character catalogue structure');await loadPrivateProducts(cat);if(document.getElementById('plush-grid'))publicPage(cat);else if(document.getElementById('galleryGrid'))galleryPage(cat);else if(document.body.dataset.adminPage==='dovlin-readiness')adminPage(cat);updateArchive(cat);renderRings();}catch(e){error('24-mate character cards are temporarily unavailable; the existing concept gallery has not been replaced. '+e.message)}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();
