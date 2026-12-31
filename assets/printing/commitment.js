const money=n=>(n/100).toLocaleString('en-CA',{style:'currency',currency:'CAD'});
const add=(parent,tag,t)=>{const el=document.createElement(tag);el.textContent=t;parent.append(el);return el};
export function mountCommitment(host,post){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Prepayment production plan</h2>
 <p>For an existing unpaid order, allocate its existing shipping charge and record a proposed delivery date per physical line. Workshop print lines need a current matched artwork, independent rights approval and capacity review. Native lines use the existing store workflow. This private plan does not change the order, reserve stock, confirm a delivery promise or authorize any supplier.</p>
 <fieldset><div class="row"><label>Pending order ID<input type="number" min="1" step="1"></label><button>Read pending order</button></div>
 <div class="receipt" role="status"></div><div class="plans"></div>
 <div class="row"><button disabled>Review production plan</button><button disabled>Record prepayment plan</button></div></fieldset>`;
 host.append(box);
 const fields=box.querySelector('fieldset'),order=box.querySelector('input'),[load,review,record]=box.querySelectorAll('button');
 const rows=box.querySelector('.plans'),status=box.querySelector('[role=status]');
 let plan=null,orderId;
 const clear=()=>{plan=null;record.disabled=true};
 const reset=()=>{clear();rows.replaceChildren();review.disabled=true;status.textContent='';orderId=null};
 order.oninput=reset;
 rows.oninput=clear;rows.onchange=clear;
 const describe=o=>[money(o.subtotal)+' goods',money(o.shipping)+' shipping',money(o.tax)+' tax',money(o.credit)+' credit',money(o.total)+' balance'].join(' · ');
 async function run(mode){
  if(!order.reportValidity()||!order.valueAsNumber)return;
  fields.disabled=true;
  const data={action:'commitment',mode,orderId:order.valueAsNumber};
  try{
   if(mode!=='read'){
    if(orderId!==data.orderId)return reset();
    if(mode==='review'){
     data.plans=[...rows.querySelectorAll('article')].map(card=>{
      const [route]=card.querySelectorAll('select'),[source,delivery,shipping]=card.querySelectorAll('input');
      if(![source,delivery,shipping].every(i=>i.reportValidity())||shipping.value==='')throw Error('INPUT');
      return {line:Number(card.dataset.line),route:route.value,source:source.value.trim(),delivery:delivery.value,shipping:Math.round(shipping.valueAsNumber*100)};
     });
    }else{
     if(!plan)return;
     data.plans=plan;
    }
   }
   const result=await post(data);
   if(mode==='read'){
    reset();orderId=data.orderId;
    status.textContent=describe(result.order)+(result.record?' · A private plan is already recorded.':'');
    const existing=new Map((result.record?.lines||[]).map(x=>[x.line,x]));
    for(const item of result.lines){
     const card=add(rows,'article','');card.dataset.line=String(item.line);
     add(card,'h3','Line '+item.line+' · '+item.units+' × '+money(item.price));
     const prev=existing.get(item.line);
     const route=add(add(card,'label','Production route'),'select','');
     route.add(new Option('Existing store workflow','native'));
     if(item.shippingRequired)route.add(new Option('Workshop print','workshop'));
     const source=add(add(card,'label','Matched design.revision.type'),'input','');source.maxLength=120;source.placeholder='maple.r1.shirt';
     const delivery=add(add(card,'label','Proposed delivery date'),'input','');delivery.type='date';
     const shipping=add(add(card,'label','Allocated shipping CAD'),'input','');shipping.type='number';shipping.min='0';shipping.step='.01';
     shipping.value=prev?(prev.shipping/100).toFixed(2):'0';source.value=prev?.source||'';delivery.value=prev?.delivery||'';
     route.value=prev?.route||'native';
     const sync=()=>{source.disabled=route.value!=='workshop';source.required=!source.disabled;if(source.disabled)source.value='';};
     route.onchange=sync;sync();
     delivery.required=item.shippingRequired;
     if(!item.shippingRequired){delivery.disabled=true;shipping.disabled=true}
     if(result.record){route.disabled=source.disabled=delivery.disabled=shipping.disabled=true}
    }
    review.disabled=!!result.record;
   }else{
    plan=mode==='review'?data.plans:null;
    record.disabled=mode!=='review'||result.recorded;
    status.textContent=describe(result.order)+' · '+(result.recorded?'Private plan recorded.':'Review passed. Confirm this plan.')+
     ' · Review expires '+new Date(result.expires).toLocaleString();
    if(result.recorded){review.disabled=true;rows.querySelectorAll('input,select').forEach(i=>i.disabled=true)}
   }
  }catch(e){
   clear();
   status.textContent={PENDING_ORDER_REQUIRED:'Choose a reconciled pending order.',PLAN_REVIEW:'Check allocations, dates, prices, quantities, rights and current workshop capacity.',PLAN_CONFLICT:'This order has a different recorded plan. Review the order before making changes.',PLAN_EXPIRED:'This plan has expired. Review the order and prepare a new quote.',INPUT:'Check the plan fields.'}[e.message]||'Unable to verify this plan. Read the pending order again.';
  }finally{fields.disabled=false}
 }
 load.onclick=()=>run('read');review.onclick=()=>run('review');record.onclick=()=>run('record');
}
