const reasons={damage:'Damaged item',missing:'Missing delivery',return:'Return request',billing:'Billing question',other:'Other'};
const steps={open:'Open review',refer:'Flag for refund review',close:'Close review'};
function add(parent,tag,label){
 const el=document.createElement(tag);el.textContent=label;parent.append(el);return el;
}
export function mountCases(host,post){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Workshop exceptions and refund review</h2>
 <p>Review private line snapshots in groups of four. Open reviews pause forward tracking entries. A refund flag is a private reminder. Use Orders separately to check payments and handle refunds. Closing a review never changes the order or clears other holds.</p>
 <fieldset><div class="row"><label>Filter by order ID (optional)<input type="number" min="1" step="1"></label>
 <button>Read workshop lines</button><button disabled>Next lines</button></div>
 <p role="status"></p><div class="lines"></div></fieldset>`;
 host.append(box);
 const fields=box.querySelector('fieldset'),filter=box.querySelector('input'),[load,next]=box.querySelectorAll('button');
 const list=box.querySelector('.lines'),status=box.querySelector('[role=status]');
 let cursor='';
 filter.oninput=()=>{cursor='';next.disabled=true;list.replaceChildren();status.textContent=''};
 async function read(after,change){
  if(!filter.reportValidity())return;
  fields.disabled=true;next.disabled=true;status.textContent='Checking workshop lines…';
  let saved=false;
  try{
   if(change){await post(change);saved=true}
   const page=await post({action:'cases',after,orderId:filter.value===''?null:filter.valueAsNumber});
   cursor=page.next;next.disabled=!cursor;list.replaceChildren();
   let attention=0;
   for(const row of page.records){
    const {orderId,line,holds,caseHistory}=row;
    const last=caseHistory.at(-1),active=last&&last.step!=='close';
    const card=add(list,'article','');
    add(card,'h3','Order '+orderId+' · Line '+line+' · '+row.stage);
    add(card,'p',row.units+' units · '+row.delivered+' delivered · '+row.remaining+' unassigned · '+row.returned+' returned · '+row.exceptions+' exceptions');
    if(holds.length||row.exceptions){attention++;add(card,'strong',[...holds,row.exceptions?'Check parcel history':''].filter(Boolean).join(' · '))}
    if(last){
     add(card,'p',reasons[last.reason]+' · '+({open:'Review open',refer:'Refund review flagged',close:'Review closed'})[last.step]);
     const log=add(card,'details','');add(log,'summary','Review history');
     for(const e of caseHistory)add(log,'p',new Date(e.at).toLocaleString()+' · '+steps[e.step]+' · '+reasons[e.reason]);
    }
    const actions=add(card,'div','');actions.className='row';
    let select;
    if(!active){
     select=add(add(actions,'label','Review reason'),'select','');
     select.add(new Option('Choose a reason',''));
     for(const [code,name] of Object.entries(reasons))select.add(new Option(name,code));
     select.required=true;
    }
    for(const step of !active?['open']:last.step==='open'?['refer','close']:['close']){
     const button=add(actions,'button',steps[step]);
     button.onclick=()=>{
      if(select&&!select.reportValidity())return;
      read(after,{action:'caseReview',orderId,line,version:caseHistory.length,step,reason:select?.value||''});
     };
    }
   }
   status.textContent=(saved?'Review recorded. No refund issued. ':'')+page.records.length+(page.records.length===1?' line':' lines')+' on this page · '+attention+(attention===1?' needs':' need')+' attention.';
  }catch(e){
   list.replaceChildren();status.textContent=(saved?'Review saved. ':change?'Review unconfirmed. ':'')+'Read workshop lines again before continuing.';
  }finally{fields.disabled=false}
 }
 load.onclick=()=>read('');next.onclick=()=>read(cursor);
}
