/* Dovlin 24 mates: read-only collection, one card per character, exact owner-authored stories and product locks. No SKU, inventory, pricing or publishing writes. */
(()=>{'use strict';
const DATA='/dovlin/data/mates_24_product_cards.json';
const $=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!==undefined)e.textContent=String(txt);return e};
const bgName=(catalog,id)=>catalog.background_names?.[id]||id.replace(/^[CT][0-9]+_/,'').replaceAll('_',' ');
function lock(label,name,hex){const row=$('div','dov24-lock');row.append($('dt','',label));const sw=$('span',hex?'swatch':'no-swatch');if(hex)sw.style.backgroundColor=hex;row.append(sw);row.append($('dd','',name));return row;}
function productPreview(c, kind, cat){
 const id=c[kind+'_background'];
 const title=kind==='tile'?'Tile':'Canvas';
 const frame=$('figure','dov24-proof');
 const stage=$('div','dov24-stage dov24-'+kind);
 const caption=$('figcaption','',title+' · '+bgName(cat,id));
 const layers=[$('img'),$('img')];
 const sources=['assets/proofs/'+id+'.webp',c.display_art];
 let loaded=0;
 const unavailable=()=>stage.replaceChildren($('span','','Preview unavailable'));
 layers.forEach((image,i)=>{
   image.alt=i?c.name+' on '+bgName(cat,id)+(c.art_quality==='provisional_match'?' (provisional)':''):'';
   image.loading='lazy';
   image.onload=()=>{if(++loaded===2)stage.classList.add('ready')};
   image.onerror=unavailable;
   image.src='/dovlin/'+sources[i];
   stage.append(image);
 });
 frame.append(stage,caption);
 return frame;
}
function figure(c,mode,cat){
 const a=$('article','dov24-card');a.id='mate-'+c.id;
 const media=$('div','dov24-art');const img=$('img');img.src='/dovlin/'+c.display_art;img.loading='lazy';img.decoding='async';img.width=420;img.height=485;img.alt=c.name+' — seated Dovlin concept with wings, horns, gold dove and maple-leaf tail';img.setAttribute('role','button');img.tabIndex=0;img.dataset.full=img.src;img.setAttribute('aria-label','Open '+c.name+' Dovlin concept artwork');media.append(img);
 const lab=$('small','',c.art_quality==='provisional_match'?'Provisional artwork':'Concept artwork');media.append(lab);
 const body=$('div','dov24-body');body.append($('span','dov24-num','Mate '+String(c.number).padStart(2,'0')+' / 24'));body.append($('h3','',c.name));body.append($('p','dov24-subtitle',c.subtitle));body.append($('p','dov24-story',c.story));
 const locks=$('dl','dov24-locks');locks.append(lock('T-shirt',c.shirt.name,c.shirt.hex),lock('Sweatshirt',c.sweatshirt.name,c.sweatshirt.hex),lock('Mug',c.mug.name,c.mug.hex));body.append(locks);
 const proofs=$('div','dov24-proofs');
 proofs.append(productPreview(c,'tile',cat),productPreview(c,'canvas',cat));
 body.append(proofs);
 body.append($('p','dov24-note',c.art_quality==='provisional_match'?'Provisional match. Artwork and colours await review. Concept only.':'Concept only. Supplier colours, print proofs and SKUs await confirmation.'));
 a.append(media,body);return a;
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
 const main=document.getElementById('main');if(!main)return;const shell=$('section','dov24-wrap dov24-admin');shell.id='owner-dovlin-24-card-preview';shell.append(intro(cat));const grid=$('div');shell.append(grid);renderCards(grid,cat,'admin');const note=$('p','dov24-note','Reference only: these product and character cards do not modify the private maker evidence, original artwork fingerprints, material BOM, safety verification or production-release decisions.');shell.append(note);
 const old=main.querySelector('section.card');main.insertBefore(shell,old||main.firstChild);
}
function error(text){const where=document.getElementById('plush-grid')||document.getElementById('main');if(!where)return;const msg=$('p','dov24-error',text);where.prepend(msg);}
async function run(){try{const r=await fetch(DATA,{cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('HTTP '+r.status);const cat=await r.json();if(cat.schema_version!=='dovlin-24-character-cards-v1'||!Array.isArray(cat.characters)||cat.characters.length!==24||new Set(cat.characters.map(c=>c.id)).size!==24)throw Error('Unexpected 24-character catalogue structure');if(document.getElementById('plush-grid'))publicPage(cat);else if(document.getElementById('galleryGrid'))galleryPage(cat);else if(document.body.dataset.adminPage==='dovlin-readiness')adminPage(cat);}catch(e){error('24-mate character cards are temporarily unavailable; the existing concept gallery has not been replaced. '+e.message)}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();