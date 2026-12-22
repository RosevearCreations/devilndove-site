/* Private jewellery preview: never produces a public copy or auto-grants asset access. */
(() => {
 const mount=document.getElementById('privateJewellery');
 if(!mount)return;
 const status=mount.querySelector('[role=status]'), grid=mount.querySelector('.jewellery-projects');
 const el=(tag,t,cls)=>{const node=document.createElement(tag);if(t)node.textContent=t;if(cls)node.className=cls;return node;};
 function clear(){grid.replaceChildren();}
 function slug(s){return s.toLowerCase().replace(/[^a-z0-9]/g,'');}
 function category(filename){return /^earrings_/i.test(filename)?'Earrings':/^necklace_/i.test(filename)?'Necklaces':/^ring_/i.test(filename)?'Rings':'Other concepts';}
 function name(filename){return filename.replace(/^(earrings|necklace|ring)_/i,'').replace(/\.[^.]+$/,'').replace(/_/g,' ').replace(/\b\w/g,ch=>ch.toUpperCase());}
 function detail(summary,c,n){const line=summary.split('\n').find(x=>x.toUpperCase().startsWith(c.toUpperCase()));if(!line)return '';return line.slice(line.indexOf(':')+1).split(';').map(x=>x.trim()).find(x=>slug(x.split('—')[0])===slug(n))||'';}
 async function preview(project,asset,button,image,msg){
  button.disabled=true; msg.textContent='Creating a short-lived, authenticated review…';
  try {
   const r=await fetch('/api/admin/creative-assets',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create_secure_review_link',creative_project_id:project,creative_asset_id:asset,expires_in_minutes:30,max_access_count:12})});
   const data=await r.json();
   const url=new URL(data?.result?.review_url||'',location.origin);
   if(!r.ok||!data.ok||url.origin!==location.origin||url.pathname!=='/api/admin/creative-asset-review'||!url.searchParams.get('token'))throw Error('Review unavailable');
   image.onerror=()=>{image.hidden=true;msg.textContent='Artwork unavailable or review expired. Open a new secure review.';};
   image.onload=()=>{msg.textContent='Private review · expires in 30 minutes';image.hidden=false;};
   image.src=url.pathname+url.search;
   button.textContent='Refresh secure artwork review';
  }catch{msg.textContent='Artwork review unavailable. You can open its private CAIP project.';}
  finally{button.disabled=false;}
 }
 function render(projects){
  clear();
  for(const project of projects){
   const section=el('section',null,'jewellery-project');
   section.append(el('h3',project.title));
   const link=el('a','Open private project media');link.href='/admin/creative-assets/?creative_project_id='+encodeURIComponent(project.project_id);section.append(link);
   const details=el('details');details.append(el('summary','Design specifications and manufacturing notes'),el('p',project.summary,'jewellery-specs'));section.append(details);
   for(const cat of ['Earrings','Necklaces','Rings','Other concepts']){
    const assets=project.assets.filter(a=>category(a.filename)===cat);
    if(!assets.length)continue;
    section.append(el('h4',cat));
    const cards=el('div',null,'jewellery-cards');
    for(const asset of assets){
     const n=name(asset.filename), card=el('article',null,'jewellery-card');
     const img=el('img');img.alt=n+' design concept';img.hidden=true;img.referrerPolicy='no-referrer';
     const info=detail(project.summary,cat,n);
     const btn=el('button','View private artwork');btn.type='button';
     const msg=el('p','Concept only — not for sale','muted');
     btn.addEventListener('click',()=>preview(project.project_id,asset.asset_id,btn,img,msg));
     card.append(el('h5',info?info.split('—')[0].trim():n));if(info)card.append(el('p',info.split('—').slice(1).join('—').trim()));card.append(img,btn,msg);cards.append(card);
    }
    section.append(cards);
   }
   grid.append(section);
  }
  status.textContent=projects.length?projects.reduce((n,p)=>n+p.assets.length,0)+' private jewellery concepts · planning only':'No completed private jewellery concept uploads found.';
 }
 async function load(){clear();status.textContent='Loading private jewellery concepts…';
  try{const r=await fetch('/api/admin/dovlin-readiness-744?jewellery=1',{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok||!Array.isArray(d.projects))throw Error();render(d.projects);}
  catch{status.textContent='Private jewellery concepts unavailable. No artwork or product data has been published.';}
 }
 mount.querySelector('button[data-refresh]').addEventListener('click',load);
 load();
})();
