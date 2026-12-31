export function mountReceipt(host,post){
 const box=document.createElement('section');
 box.innerHTML='<h2>Signed supplier event review</h2><p>Look up a recorded event against its native order. Events are observations only. The live provider subscription and mapping writer remain disabled.</p><fieldset><div class="row"><label>Native order ID<input type="number" min="1" step="1" required></label><label>Supplier event ID<input maxlength="36" pattern="[a-f0-9-]{36}" required></label><button>Read signed event receipt</button></div><p role="status"></p><ul></ul></fieldset>';
 host.append(box);
 const fields=box.querySelector('fieldset'),[order,event]=box.querySelectorAll('input'),button=box.querySelector('button'),out=box.querySelector('[role=status]'),list=box.querySelector('ul');
 function reset(){out.textContent='';list.replaceChildren()}
 order.oninput=event.oninput=reset;
 button.onclick=async()=>{
  if(!order.reportValidity()||!event.reportValidity())return;
  reset();fields.disabled=true;out.textContent='Reading private receipt…';
  try{
   const x=await post({action:'tracking',mode:'receipt',orderId:order.valueAsNumber,eventId:event.value.trim()});
   out.textContent=x.current?'Recorded observation; current native mapping. Review before any action.':'The native mapping changed or is unavailable. Hold for review.';
   for(const v of [x.topic,'Event: '+new Date(x.at).toLocaleString(),'Received: '+new Date(x.receivedAt).toLocaleString(),x.lines.length?'Native lines: '+x.lines.join(', '):'No individual line attribution supplied']){
    const li=document.createElement('li');li.textContent=v;list.append(li);
   }
  }catch(e){out.textContent=e.message==='RECEIPT_REQUIRED'?'No matching receipt for this order.':'Receipt cannot be verified. Review the order and event ID.'}
  finally{fields.disabled=false}
 };
}
