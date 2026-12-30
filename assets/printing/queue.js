export function mountQueue(host,post,types){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Saved products</h2>
 <p>Find a private draft by the start of its design ID. Review totals and holds reflect the time of the saved review. Reopen a product to check current supplier warnings.</p>
 <div class="row"><label>Design starts with<input maxlength="48" placeholder="All saved designs"></label>
 <button>Find saved products</button><button class="secondary" disabled>Next 12</button></div>
 <p role="status"></p><div class="proof-grid"></div>`;
 host.querySelector('section').after(box);
 const [search,more]=box.querySelectorAll('button'),filter=box.querySelector('input');
 const status=box.querySelector('[role=status]'),grid=box.querySelector('.proof-grid');
 const add=(parent,tag,content)=>{const e=document.createElement(tag);e.textContent=content;parent.append(e);return e};
 const labels={PENDING:'Awaiting review',HOLD:'Held',REVIEW_ONLY:'Reviewed privately'};
 let next='';
 filter.oninput=()=>{next='';more.disabled=true;grid.replaceChildren();status.textContent=''};
 async function page(after){
  filter.disabled=search.disabled=more.disabled=true;
  grid.replaceChildren();status.textContent='Reading saved products…';next='';
  try{
   const result=await post({action:'queue',filter:filter.value.trim().toLowerCase(),after});
   next=result.next;
   for(const item of result.records){
    const row=add(grid,'article','');
    add(row,'strong',labels[item.status]);
    add(row,'h3',types[item.type]);
    add(row,'p',item.design+' · '+item.revision);
    add(row,'p',[item.route==='workshop'?'Workshop':'Printify',item.colour,item.size].filter(Boolean).join(' · '));
    if(item.profit!==null)add(row,'p','Batch profit CAD $'+(item.profit/100).toFixed(2)+' · '+(item.margin/100).toFixed(2)+'%');
    for(const reason of item.holds)add(row,'p',reason);
    add(row,'small',new Date(item.at).toLocaleString());
    const show=add(row,'button','View saved details');
    const details=add(row,'p','');details.setAttribute('role','status');
    show.onclick=async()=>{
     show.disabled=true;
     try{
      const {draft,receipt,holds}=await post({action:'inspect',design:item.design,revision:item.revision,type:item.type});
      const o=draft.options;
      details.textContent=[o.area,'Left '+o.x+' px','Top '+o.y+' px',o.mockup,
       receipt?'Recorded quantity '+receipt.plan.qty:'Awaiting artwork and cost review',
       ...holds,'Private only'].filter(Boolean).join(' · ');
     }catch{details.textContent='Could not read this saved product. Try again.'}
     finally{show.disabled=false}
    };
   }
   const counts=Object.keys(labels).map(k=>labels[k]+' '+result.records.filter(i=>i.status===k).length);
   status.textContent=result.records.length?'This page · '+counts.join(' · ')+(next?' · More results available':''):'No saved products found.';
  }catch{status.textContent='Cannot open the list. Use letters, numbers and hyphens for the design prefix.'}
  finally{filter.disabled=search.disabled=false;more.disabled=!next}
 }
 search.onclick=()=>page('');more.onclick=()=>page(next);
 filter.onkeydown=e=>{if(e.key==='Enter')search.click()};
}

export function capacityPanel(host,post,types){
 const panel=document.createElement('section');
 panel.innerHTML=`<h2>Shared workshop capacity</h2>
 <p>Set a planning limit for a product across all designs. Pausing flags workshop reviews. It never changes existing orders, reserves stock or sends work to Printify.</p>
 <div class="row"><label>Workshop product<select></select></label><button>Read current capacity</button></div>
 <fieldset hidden><div class="row"><label>Available units<input type="number" required min="0" max="1000000" step="1"></label>
 <label><input type="checkbox"> Pause this product</label><button>Save shared capacity</button></div></fieldset>
 <p role="status"></p><details hidden><summary>Recent capacity changes</summary><div></div></details>`;
 host.querySelector('section').nextElementSibling.after(panel);
 const get=s=>panel.querySelector(s),select=get('select'),open=get('button'),form=get('fieldset'),save=get('fieldset button');
 const units=get('input'),pause=get('input[type=checkbox]'),out=get('p[role=status]'),history=get('details');
 for(const [type,name] of Object.entries(types))select.add(new Option(name,type));
 let version;
 const reset=()=>{form.hidden=history.hidden=true;version=null;out.textContent=''};
 select.onchange=reset;
 const line=p=>new Date(p.at).toLocaleString()+' · '+(p.available?'Available':'Paused')+' · '+p.units+' units · Revision '+p.version;
 async function run(change){
  if(change&&(!units.reportValidity()||version===null))return;
  select.disabled=open.disabled=form.disabled=true;
  try{
   const request={action:'capacity',type:select.value};
   if(change)Object.assign(request,{units:units.valueAsNumber,available:!pause.checked,version});
   const result=await post(request),p=result.policy;
   units.value=p?.units??'';pause.checked=p?!p.available:true;version=p?.version??0;
   form.hidden=false;
   out.textContent=p?(change?'Saved · ':'')+line(p):'No shared setting yet. Enter a limit and select whether to pause.';
   const list=get('details div');list.replaceChildren();
   for(const row of (result.history||[]).slice().reverse()){
    const entry=document.createElement('p');entry.textContent=line(row);list.append(entry);
   }
   history.hidden=!list.childElementCount;
  }catch{reset();out.textContent='Could not confirm this setting. Read current capacity before making changes.'}
  finally{select.disabled=open.disabled=form.disabled=false}
 }
 open.onclick=()=>run(false);save.onclick=()=>run(true);
}

export function orderPanel(host,post){
 const panel=document.createElement('section');
 panel.innerHTML=`<h2>Check an existing order</h2>
 <p>Compare the saved order with checkout totals, payment state and the latest fulfilment history. This check cannot approve production, reserve items or change an order.</p>
 <div class="row"><label>Internal order ID<input type="number" required min="1" step="1"></label>
 <button>Check order records</button></div><p role="status" class="receipt"></p>`;
 host.append(panel);
 const input=panel.querySelector('input'),btn=panel.querySelector('button'),out=panel.querySelector('[role=status]');
 input.oninput=()=>out.textContent='';
 btn.onclick=async()=>{
  if(!input.reportValidity())return;
  input.disabled=btn.disabled=true;out.textContent='Checking order…';
  try{
   const result=await post({action:'orderCheck',orderId:input.valueAsNumber});
   out.textContent=[result.stage.replaceAll('_',' '),result.amount===null?'Check total in Orders':'Order total CAD $'+(result.amount/100).toFixed(2),
    ...result.lines.map(i=>'Line '+i.line+' · Product '+(i.product||'unlinked')+' · Units '+i.units),
    ...result.holds,result.holds.length?'Held for review':'No balance or status exceptions detected',
    'Product mapping, funds and production approval remain separate.'].join('\n');
  }catch{out.textContent='Cannot verify this order. Review the ID and full record in Orders.'}
  finally{btn.disabled=input.disabled=false}
 };
}
