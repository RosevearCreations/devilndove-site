export function mountCreationReview(host,post,types){
 const panel=document.createElement('section');
 panel.innerHTML='<h2>Review supplier product creation</h2><p>Use the design and revision above. Select up to four saved Printify products at a time to review their exact provider, native product, price, artwork placement and rights. No files are uploaded and no products are created or published.</p><fieldset><div class="row"></div><button>Review selected supplier products</button><p role="status"></p><div class="receipt"></div></fieldset>';
 host.append(panel);
 const row=panel.querySelector('.row'),button=panel.querySelector('button'),out=panel.querySelector('[role=status]'),result=panel.querySelector('.receipt');
 for(const [type,label] of Object.entries(types)){const l=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=type;l.append(input,document.createTextNode(' '+label));row.append(l)}
 const inputs=[...row.querySelectorAll('input')],form=panel.querySelector('fieldset');
 let sequence=0;
 const reset=()=>{sequence++;out.textContent='';result.replaceChildren()};
 inputs.forEach(i=>i.onchange=reset);
 for(const id of ['design','rev','mate'])document.getElementById(id).addEventListener('input',reset);
 button.onclick=async()=>{
  reset();const ticket=sequence,selected=inputs.filter(i=>i.checked).map(i=>i.value),design=document.getElementById('design').value.trim().toLowerCase(),revision=document.getElementById('rev').value.trim().toLowerCase();
  if(!selected.length||selected.length>4||!design||!revision){out.textContent='Enter a design and revision and choose one to four products.';return}
  form.disabled=true;
  try{
   const r=await post({action:'mapping',mode:'supplierPacket',design,revision,selected});
   if(ticket!==sequence)return;
   out.textContent='Review only. Supplier artwork upload and provider product creation remain disabled.';
   for(const p of r.records){
    const article=document.createElement('article'),title=document.createElement('strong'),details=document.createElement('p'),list=document.createElement('ul');
    title.textContent=types[p.type];details.textContent=p.variantId?'Shop '+p.shopId+' · Blueprint '+p.blueprintId+' · Provider '+p.providerId+' · Variant '+p.variantId+' · Native Product '+(p.nativeProductId??'unmatched')+' · CAD '+(p.priceCadCents==null?'unconfirmed':(p.priceCadCents/100).toFixed(2)):'No verified supplier draft';
    article.append(title,details);
    if(p.area){const area=document.createElement('p');area.textContent=p.area.position+' · '+p.area.decoration+' · '+p.area.width+' × '+p.area.height+' px';article.append(area)}
    for(const hold of p.holds){const li=document.createElement('li');li.textContent=hold;list.append(li)}
    const status=document.createElement('p');status.textContent=p.holds.length?'Held for review':'Evidence ready for review; upload and product creation still disabled.';article.append(status,list);result.append(article);
   }
  }catch{if(ticket===sequence)out.textContent='Cannot verify selected products. Reopen the saved catalogue and artwork evidence.'}
  finally{form.disabled=false}
 };
}
