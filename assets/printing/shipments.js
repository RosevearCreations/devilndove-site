// Local rehearsal only. Keep supplier costs separate from shipping charged at checkout.
const id=x=>typeof x==='string' && /^TEST-[a-z0-9_-]{1,48}$/i.test(x);
const cents=x=>Number.isSafeInteger(x)&&x>=0;
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x);
const transitions={
 planned:['accepted','uncertain','cancelled','failed'],
 uncertain:['confirmed','failed','cancelled'],
 accepted:['shipped','failed','cancelled'],
 shipped:['delivered','returned'],delivered:['returned']
};
function check(value,reason){if(!value)throw Error(reason)}
export function reconcile({order,items,parcels,events=[]}){
 check(id(order.id)&&order.currency==='CAD'&&day(order.date),'Use a test order and CAD');
 const {shipping_cents:shipping,subtotal_cents:subtotal,tax_cents:tax,discount_cents:credit,total_cents:total}=order;
 check([shipping,subtotal,tax,credit,total,subtotal+shipping+tax].every(cents)&&
  subtotal+shipping+tax-credit===total&&total>0,'Order balance differs');
 const lines=new Map(),packages=new Map(),seen=new Map();
 let goods=0,freight=0,duplicates=0;
 check(Array.isArray(items)&&items.length&&Array.isArray(parcels)&&Array.isArray(events),'Check lists');
 for(const line of items){
  check(id(line.id)&&!lines.has(line.id)&&cents(line.quantity)&&line.quantity>0&&cents(line.unit_price_cents)&&
   day(line.promised)&&line.promised>=order.date&&['IN_HOUSE','PRINT_ON_DEMAND'].includes(line.route),'Check frozen lines');
  goods+=line.quantity*line.unit_price_cents;
  lines.set(line.id,{...line,left:line.quantity});
 }
 check(goods===subtotal,'Item prices differ');
 for(const p of parcels){
  check(id(p.id)&&!packages.has(p.id)&&day(p.expected)&&p.expected>=order.date&&cents(p.shipping_cents)&&
   Array.isArray(p.parts)&&p.parts.length,'Check parcels');
  freight+=p.shipping_cents;
  let late=false;
  for(const part of p.parts){
   const line=lines.get(part.line);
   check(line&&line.route===p.route&&cents(part.quantity)&&part.quantity&&part.quantity<=line.left,'Check quantities and routes');
   line.left-=part.quantity;
   late ||= p.expected>line.promised;
  }
  packages.set(p.id,{id:p.id,route:p.route,expected:p.expected,late,shipping:p.shipping_cents,state:'planned'});
 }
 check(freight===shipping&&[...lines.values()].every(l=>!l.left),'Unallocated items or shipping');
 for(const e of events){
  const parcel=packages.get(e.parcel);
  check(e.order===order.id&&id(e.id)&&parcel&&typeof e.state==='string','Check tracking reference');
  const key=JSON.stringify([e.parcel,e.state,e.tracking??null]);
  if(seen.has(e.id)){
   check(seen.get(e.id)===key,'Conflicting tracking event');
   duplicates++;continue;
  }
  seen.set(e.id,key);
  check(transitions[parcel.state]?.includes(e.state),'Reconcile tracking sequence');
  check(e.state==='shipped'?id(e.tracking):e.tracking===undefined,'Check tracking ID');
  if(e.state==='shipped')parcel.tracking=e.tracking;
  parcel.state=e.state==='confirmed'?'accepted':e.state;
 }
 const rows=[...packages.values()];
 return {total,duplicates,rows,holds:rows.filter(p=>p.late||['uncertain','failed','cancelled','returned'].includes(p.state)).length,
  delivered:rows.filter(p=>p.state==='delivered').length};
}
export function example(){
 const order={id:'TEST-42',date:'2026-12-29',currency:'CAD',subtotal_cents:8500,shipping_cents:1500,tax_cents:1300,discount_cents:2000,total_cents:9300};
 const items=[{id:'TEST-ring',quantity:1,unit_price_cents:3500,route:'IN_HOUSE',promised:'2027-01-05'},
 {id:'TEST-tee',quantity:2,unit_price_cents:2500,route:'PRINT_ON_DEMAND',promised:'2027-01-09'}];
 const parcels=items.map((i,k)=>({id:'TEST-box'+k,route:i.route,expected:i.promised,shipping_cents:k?900:600,parts:[{line:i.id,quantity:i.quantity}]}));
 const events=['accepted','shipped','uncertain'].map((state,k)=>({id:'TEST-event'+k,order:order.id,parcel:parcels[Number(k===2)].id,state,...(k===1?{tracking:'TEST-123'}:{})}));
 return {order,items,parcels,events};
}
export function mountShipments(host){
 const panel=document.createElement('section');
 panel.innerHTML='<h2>Split shipping rehearsal</h2><p>Try a workshop ring and two printed shirts. Only use synthetic TEST- identifiers and amounts in cents. This stays in your browser. An uncertain shipment needs confirmation before any retry.</p><details><summary>Edit sample order and tracking events</summary><textarea aria-label="Sample shipment data" rows="12" style="width:100%" maxlength="64000"></textarea></details><button>Check shipments</button><div role="status"></div>';
 const input=panel.querySelector('textarea'),result=panel.querySelector('div');
 input.value=JSON.stringify(example(),null,2);
 input.oninput=()=>result.replaceChildren();
 const money=n=>'CAD $'+(n/100).toFixed(2);
 panel.querySelector('button').onclick=()=>{
  result.replaceChildren();
  try{
   const report=reconcile(JSON.parse(input.value));
   result.textContent=money(report.total)+' after credit · '+report.delivered+' of '+report.rows.length+' delivered · '+report.holds+' for review · '+report.duplicates+' duplicates ignored';
   for(const p of report.rows){
    const row=document.createElement('p');
    row.textContent=[p.id,p.route==='IN_HOUSE'?'Workshop':'Print provider',money(p.shipping)+' shipping',p.expected,p.late?'Past promise':'Within promise',p.state,p.tracking].filter(Boolean).join(' · ');
    result.append(row);
   }
  }catch(e){result.textContent='Hold · '+(e.constructor===Error?e.message:'Check the sample format')}
 };
 host.append(panel);
}
