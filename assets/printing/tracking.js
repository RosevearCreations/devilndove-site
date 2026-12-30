const labels={planned:'Planned',uncertain:'Uncertain',cleared:'Confirmed unshipped',shipped:'Shipped',
 delivered:'Delivered',exception:'Delivery problem',resolved:'Problem resolved',returned:'Returned',failed:'Failed',cancelled:'Cancelled'};
const errors={NO_SNAPSHOT:'Save a workshop line snapshot first.',INPUT:'Use positive whole units and short codes with letters, numbers, hyphens or underscores.',
 SEQUENCE:'Check the previous parcel status. Start a new parcel with Planned.',QUANTITY:'Check the units against the line or existing parcel.',
 EVENT_CONFLICT:'That event ID is already in use.',TRACKING_CONFLICT:'That tracking number belongs to another parcel on this line.',
 ORDER_REVIEW:'Resolve the order holds in Orders first.',HISTORY_FULL:'History is full. Keep this line under manual review.'};
export function mountTracking(host,post){
 const panel=document.createElement('section');
 panel.innerHTML=`<h2>Private workshop tracking</h2>
 <p>Record observations against a saved line snapshot. This log cannot ship, refund, retry, contact a customer or change order status. Confirm events with the carrier before recording.</p>
 <div class="row"><label>Tracking order ID<input type="number" min="1"></label><label>Tracking line ID<input type="number" min="1"></label>
 <button>Read tracking history</button></div><p class="receipt" role="status"></p>
 <fieldset hidden><p>Use one parcel code throughout its journey. Reuse an event ID only when retrying that same entry. No names or addresses.</p>
 <div class="proof-grid"><label>Parcel code<input maxlength="48"></label><label>Event ID<input maxlength="48"></label>
 <label>Parcel units<input type="number" min="1"></label><label>Parcel status<select></select></label>
 <label>Tracking number when shipped<input maxlength="48" disabled></label></div><button>Record private event</button></fieldset>
 <details><summary>Event history</summary><ol></ol></details>`;
 host.append(panel);
 const [order,line,parcel,id,qty,tracking]=panel.querySelectorAll('input');
 const [load,save]=panel.querySelectorAll('button'),out=panel.querySelector('[role=status]'),form=panel.querySelector('fieldset'),
  state=panel.querySelector('select'),history=panel.querySelector('ol');
 for(const [value,name] of Object.entries(labels))state.add(new Option(name,value));
 state.onchange=()=>{tracking.disabled=state.value!=='shipped';tracking.value=''};
 let version;
 order.oninput=line.oninput=()=>{
  version=null;form.hidden=true;out.textContent='';history.replaceChildren();
  parcel.value=id.value=qty.value=tracking.value='';state.value='planned';state.onchange();
 };
 async function run(add){
  const request={action:'tracking',orderId:order.valueAsNumber,line:line.valueAsNumber};
  if(add)Object.assign(request,{version,event:{parcel:parcel.value.trim(),id:id.value.trim(),qty:qty.valueAsNumber,
    state:state.value,tracking:tracking.value.trim()}});
  order.disabled=line.disabled=form.disabled=load.disabled=true;
  try{
   const data=await post(request);version=data.version;form.hidden=false;
   out.textContent=[add?(data.duplicate?'Already recorded.':'Private event recorded.'):'Workshop line · '+data.stage,
    data.units+' units · '+data.remaining+' unassigned · '+data.delivered+' delivered · '+data.returned+' returned · '+data.exceptions+' exceptions',
    ...data.holds,...data.parcels.map(p=>[p.parcel,p.units+' units',labels[p.state],p.tracking].filter(Boolean).join(' · '))].join('\n');
   history.replaceChildren();
   for(const e of data.events.slice().reverse()){
    const li=document.createElement('li');li.textContent=[new Date(e.at).toLocaleString(),e.id,e.parcel,labels[e.state],e.qty].join(' · ');history.append(li);
   }
   if(add){id.value='';tracking.value=''}
  }catch(e){
   out.textContent=errors[e.message]||'Entry unconfirmed. Read the history before retrying.';
   if(!errors[e.message]||!add){version=null;form.hidden=true;history.replaceChildren()}
  }finally{order.disabled=line.disabled=form.disabled=load.disabled=false}
 }
 load.onclick=()=>run(false);save.onclick=()=>run(true);
}
