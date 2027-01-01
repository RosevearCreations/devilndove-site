export function mountCreationReview(host,post,types){
 const panel=document.createElement('section');
 panel.innerHTML='<h2>Review supplier product creation</h2><p>Use the design and revision above. Select the saved Printify products to review their exact provider, native product, price, artwork placement and rights. Products are checked in groups of four. No files are uploaded and no products are created or published.</p><fieldset><div class="row"></div><button type="button" class="secondary" data-select-all>Select all product types</button><button type="button" data-review>Review selected supplier products</button><button type="button" class="secondary" data-intent>Record private creation intent</button><p role="status"></p><div class="receipt"></div></fieldset>';
 host.append(panel);
 const row=panel.querySelector('.row'),button=panel.querySelector('[data-review]'),out=panel.querySelector('[role=status]'),result=panel.querySelector('.receipt');
 for(const [type,label] of Object.entries(types)){const l=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=type;l.append(input,document.createTextNode(' '+label));row.append(l)}
 const inputs=[...row.querySelectorAll('input')],form=panel.querySelector('fieldset');
 let sequence=0;
 const reset=()=>{sequence++;out.textContent='';result.replaceChildren()};
 inputs.forEach(i=>i.onchange=reset);
 panel.querySelector('[data-select-all]').onclick=()=>{for(const input of inputs)input.checked=true;reset()};
 for(const id of ['design','rev','mate'])document.getElementById(id).addEventListener('input',reset);
 const run=async(record)=>{
  reset();const ticket=sequence,selected=inputs.filter(i=>i.checked).map(i=>i.value),design=document.getElementById('design').value.trim().toLowerCase(),revision=document.getElementById('rev').value.trim().toLowerCase();
  if(!selected.length||!design||!revision){out.textContent='Enter a design and revision and choose at least one product type.';return}
  form.disabled=true;
  try{
   let completed=0;
   for(let offset=0;offset<selected.length;offset+=4){
    if(ticket!==sequence)return;
    const group=selected.slice(offset,offset+4);
    out.textContent='Reviewing '+(offset+1)+'–'+(offset+group.length)+' of '+selected.length+' selected products…';
    const r=await post({action:'mapping',mode:record?'supplierIntent':'supplierPacket',design,revision,selected:group});
    if(ticket!==sequence)return;
    if(!Array.isArray(r.records)||r.records.length!==group.length||r.records.some((p,i)=>p.type!==group[i]))throw Error('INCOMPLETE');
    for(const p of r.records){
    const article=document.createElement('article'),title=document.createElement('strong'),details=document.createElement('p'),list=document.createElement('ul');
    title.textContent=types[p.type];details.textContent=p.variantId?'Shop '+p.shopId+' · Blueprint '+p.blueprintId+' · Provider '+p.providerId+' · Variant '+p.variantId+' · Native Product '+(p.nativeProductId??'unmatched')+' · CAD '+(p.priceCadCents==null?'unconfirmed':(p.priceCadCents/100).toFixed(2)):'No verified supplier draft';
    article.append(title,details);
    if(p.area){const area=document.createElement('p');area.textContent=p.area.position+' · '+p.area.decoration+' · '+p.area.width+' × '+p.area.height+' px';article.append(area)}
    for(const hold of p.holds){const li=document.createElement('li');li.textContent=hold;list.append(li)}
    const status=document.createElement('p');status.textContent=p.holds.length?'Held for review':'Evidence ready for review; upload and product creation still disabled.';article.append(status,list);
    const intent=document.createElement('p');intent.textContent='Private intent: '+({NONE:'Not recorded',CURRENT:'Current evidence matches',EXISTS:'Already recorded',RECORDED:'Recorded',CONFLICT:'Evidence changed or record invalid — use a new revision',HELD:'Held for review',RECHECK:'Recheck before retry'}[p.intent]||'Unavailable');article.append(intent)
    result.append(article);
    }
    completed+=group.length;
   }
   out.textContent=(record?'Intent review completed for ':'Reviewed ')+completed+' of '+selected.length+' selected products. Supplier artwork upload and provider product creation remain disabled.';
  }catch{if(ticket===sequence)out.textContent=record?'Intent review incomplete. Earlier recorded intents remain private; retry safely to reconcile.':'Review incomplete. Previously shown rows are only partial evidence. Reopen the saved catalogue and artwork evidence, then retry.'}
  finally{form.disabled=false}
 };
 button.onclick=()=>run(false);panel.querySelector('[data-intent]').onclick=()=>run(true);
}
