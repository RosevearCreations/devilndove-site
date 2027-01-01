const money=n=>'CAD $'+(n/100).toFixed(2);
const fields={
 templateW:['Template width (px)'],templateH:['Template height (px)'],qty:['Units',1],capacity:['Workshop units available',0],
 shipping:['Delivery cost (CAD)'],shippingPaid:['Delivery charged (CAD)'],tax:['Tax collected (CAD)'],
 packaging:['Packaging (CAD)'],handling:['Handling (CAD)'],feeBps:['Processing fee (%)'],fixed:['Fixed fee (CAD)'],
 funds:['Settled supplier funds (CAD)',0],minimum:['Minimum profit (CAD)'],margin:['Minimum margin (%)']
};
const integers=new Set(['templateW','templateH','qty','capacity']);
export async function decode(file){
 if(!file||file.type!=='image/png'||file.size>12582912)throw Error('Choose a PNG up to 12 MiB.');
 const bytes=await file.arrayBuffer(),view=new DataView(bytes);
 if(bytes.byteLength<33||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||
    view.getUint32(8)!==13||view.getUint32(12)!==0x49484452)throw Error('Invalid PNG header.');
 const width=view.getUint32(16),height=view.getUint32(20);
 if(!width||!height||width>20000||height>20000||width*height>24000000)throw Error('Use a PNG up to 24 megapixels and 20,000 pixels per side.');
 const image=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 const bitmap=await createImageBitmap(file);
 if(bitmap.width!==width||bitmap.height!==height){bitmap.close();throw Error('Export the PNG without rotation.')}
 return {bitmap,width,height,image};
}
function describe(r,holds){
 return [r.status==='HOLD'?'Held at review':'For review only',r.design+' / '+r.revision+' / '+r.type+' · '+r.route,
  new Date(r.at).toLocaleString()+' · '+r.plan.qty+' units · '+r.area+' · '+r.plan.width+' × '+r.plan.height+' px',
  'Revenue excluding tax '+money(r.revenue)+' · Total cost '+money(r.total)+' · Processing '+money(r.fees),
  'Profit '+money(r.profit)+' · Margin '+(r.marginBps/100).toFixed(2)+'% · Funding gap '+money(r.gap),
  ...new Set([...r.holds,...holds]),'Artwork SHA-256 '+r.plan.image].join('\n');
}
export function mountProof(host,post,types){
 const panel=document.createElement('section');
 panel.innerHTML=`<h2>Artwork and cost review</h2>
 <p>Enter the saved design ID and revision above, then choose one saved product here. The PNG stays on this device. Saving records its fingerprint, placement, estimates and review holds. Keep the original file separately.</p>
 <div class="row"><label>Saved product<select id="proofProduct"></select></label><button id="inspectProof">Open saved product</button></div>
 <p role="status" id="proofInfo"></p>
 <fieldset hidden><p>Use the template dimensions in pixels. The preview shows placement at original size, scaled to fit this screen. The checkerboard represents transparency.</p>
 <label>Print artwork (PNG)<input type="file" accept="image/png"></label>
 <p>Enter totals for the whole batch in CAD, including any currency conversion in your costs. Enter 0 for charges that do not apply.</p>
 <div class="proof-grid"></div><label><input type="checkbox"> Workshop available</label>
 <button id="previewProof">Preview placement</button>
 <canvas hidden class="proof-preview" aria-label="Scaled print area and artwork"></canvas>
 <p role="status" id="proofStatus"></p><button id="saveProof" disabled>Save private review</button></fieldset>
 <p class="receipt" role="status"></p><small>One permanent review per saved product and revision. Copy to a new revision for changes. No job, purchase, reservation or approval is created.</small>`;
 host.querySelector('section').after(panel);
 const get=s=>panel.querySelector(s),select=get('select'),info=get('#proofInfo'),form=get('fieldset'),out=get('.receipt'),
  status=get('#proofStatus'),canvas=get('canvas'),save=get('#saveProof'),open=get('#inspectProof'),preview=get('#previewProof');
 for(const [type,name] of Object.entries(types))select.add(new Option(name,type));
 const inputs={};
 for(const [k,[label,value]] of Object.entries(fields)){
  const wrap=document.createElement('label'),input=inputs[k]=document.createElement('input');
  wrap.textContent=label;input.type='number';input.required=true;
  input.min=['templateW','templateH','qty'].includes(k)?1:0;
  input.max=({qty:10000,capacity:1000000,templateW:20000,templateH:20000,feeBps:100,margin:100})[k]||10000000;
  input.step=integers.has(k)?1:0.01;input.value=value??'';wrap.append(input);get('.proof-grid').append(wrap);
 }
 let serial=0,draft,plan,ref,version;
 const invalidate=()=>{serial++;plan=null;save.disabled=true;status.textContent='';out.textContent='';canvas.hidden=true;canvas.width=1};
 const reset=()=>{invalidate();form.hidden=true;draft=null;info.textContent='';out.textContent='';
  get('[type=file]').value='';get('[type=checkbox]').checked=false;
  for(const [k,input] of Object.entries(inputs))input.value=fields[k][1]??''};
 for(const id of ['design','rev','mate'])document.getElementById(id).addEventListener('input',reset);
 select.onchange=reset;form.oninput=invalidate;
 const identity=()=>({design:document.getElementById('design').value.trim().toLowerCase(),revision:document.getElementById('rev').value.trim().toLowerCase(),type:select.value});
 open.onclick=async()=>{
  reset();const ticket=serial;ref=identity();
  try{
   const result=await post({...ref,action:'inspect'});
   if(ticket!==serial)return;
   draft=result.draft;
   if(result.policy){
    inputs.capacity.value=result.policy.units;
    get('[type=checkbox]').checked=result.policy.available;
   }
   const o=draft.options;
   if(result.supplierArea){
    inputs.templateW.value=result.supplierArea.width;inputs.templateH.value=result.supplierArea.height;
   }
   info.textContent=[draft.design,draft.revision,types[o.type],o.colour,o.size,o.route,o.area,'Left '+o.x+' px','Top '+o.y+' px',
    result.supplierArea?'Supplier position: '+result.supplierArea.position+' · '+result.supplierArea.decoration+' · '+result.supplierArea.width+' × '+result.supplierArea.height+' px':'',...result.holds].filter(Boolean).join(' · ');
   if(result.receipt){out.textContent=describe(result.receipt,result.holds);return}
   if(!o.cost||!o.price||!o.area.trim()){out.textContent='Save a new revision with cost, retail price and print area.';return}
   info.textContent+=' · Unit cost '+money(o.cost)+' · Retail '+money(o.price);form.hidden=false;
  }catch{if(ticket===serial)info.textContent='Cannot open this product. Check the saved design, revision and product.'}
 };
 preview.onclick=async()=>{
  invalidate();const ticket=serial;
  for(const input of Object.values(inputs))if(!input.reportValidity())return;
  let bitmap;
  try{
   const art=await decode(get('[type=file]').files[0]);bitmap=art.bitmap;
   if(ticket!==serial)return;
   const {width,height,image}=art,{x,y}=draft.options;
   const data={width,height,image,available:get('[type=checkbox]').checked};
   for(const [k,input] of Object.entries(inputs))data[k]=Math.round(input.valueAsNumber*(integers.has(k)?1:100));
   const {templateW:w,templateH:h}=data;
   if(x+width>w||y+height>h){status.textContent='Artwork extends beyond the template. Check the saved offsets and image size.';return}
   const scale=Math.min(900/w,650/h,1);
   canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
   const ctx=canvas.getContext('2d');ctx.scale(canvas.width/w,canvas.height/h);ctx.drawImage(bitmap,x,y);
   canvas.hidden=false;
   status.textContent='Checking saved costs and availability…';
   const result=await post({...ref,plan:data,action:'estimate'}).catch(()=>null);
   if(ticket!==serial)return;
   if(!result?.preview){status.textContent='Estimate unavailable. Reopen the saved product and check for an existing review.';return}
   out.textContent='Unsaved estimate · '+describe(result.receipt,result.holds);
   version=result.receipt.capacityRevision;plan=data;save.disabled=false;
   status.textContent=width+' × '+height+' px fits the template. Check the preview before saving. This does not verify print quality.';
  }catch(e){if(ticket===serial)status.textContent=e.constructor===Error?e.message:'Unable to decode this PNG.'}
  finally{bitmap?.close()}
 };
 save.onclick=async()=>{
  if(!plan||JSON.stringify(identity())!==JSON.stringify(ref)){reset();return}
  const ticket=serial;form.disabled=true;open.disabled=true;
  try{
   const result=await post({...ref,plan,version,action:'proof'});
   if(ticket!==serial)return;
   reset();out.textContent=describe(result.receipt,result.holds);
  }catch(e){if(ticket===serial){invalidate();status.textContent=e.message==='CAPACITY_CHANGED'?'Workshop changed. Reopen and preview again.':'Save unconfirmed. Reopen the saved product to check for an existing review.'}}
  finally{form.disabled=false;open.disabled=false}
 };
}
