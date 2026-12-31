import {review,stage} from './pod-review.js';
const el=id=>document.getElementById(id);
const endpoint='/api/admin/workshop-capacity';
const money=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(n/100);
const words=s=>s.toLowerCase().replaceAll('_',' ');
function example(){
 const now=Date.now();
 const line={productId:42,variant:'maple-mug-11oz',quantity:12,designRevision:'maple-2',
  retailCadCents:2400,maxDays:8,destination:'ON',mode:'HYBRID',stage:'QUOTE',
  private:false,approved:true,overflowApproved:true};
const snapshot={shopId:41,provider:8,blueprint:5,complete:true,observedAt:now,selected:[91],
 variants:[{supplier:'printify',blueprint:5,provider:8,variantId:91,title:'White 11oz'}]};
const q={...line,key:'printify/41/5/8/91',revision:1,quotedAt:now,expiresAt:now+3600000,
 currency:'USD',fxAt:now,fxSource:'synthetic',cadMicrosPerUnit:1400000,unitCost:700,
 shippingCost:1500,supplierTax:0,shippingCollectedCad:1200,taxCollectedCad:3900,
 packagingCad:600,handlingCad:900,feeBps:290,fixedFeeCad:30,minimumMarginBps:3000,
 minimumProfitCad:5000,settledSupplierFundsCad:15000,country:'CA',days:7,
 enabled:true,mappingApproved:true,qualityApproved:true,finishedGoods:true};
const art=q.artwork={productId:42,variant:line.variant,designRevision:line.designRevision,key:q.key,revision:1,
 original:{private:true,immutable:true,hash:'a'.repeat(64)},
 derivative:{source:'a'.repeat(64),authorized:true,hash:'b'.repeat(64),width:900,height:600},
 area:{position:'front',width:1000,height:700,template:'c'.repeat(64)},x:100,y:100,
 proof:{approved:true,hash:'d'.repeat(64),source:'b'.repeat(64),key:q.key,revision:1,
 template:'c'.repeat(64),position:'front',x:100,y:100,width:900,height:600,areaWidth:1000,areaHeight:700}};

 return {line,workshop:{available:true,remaining:5},snapshot,quotes:[q]};
}
function add(parent,tag,value){
 const node=document.createElement(tag);
 node.textContent=value;
 parent.append(node);
 return node;
}
let batch;
function paint(){
 const out=el('report');
 out.replaceChildren();
 if(!batch)return;
 try{
  const remaining=el('remaining').valueAsNumber;
  if(!el('remaining').validity.valid)throw Error();
  const {decision,estimates,rows}=review({...batch,workshop:{available:!el('pause').checked,remaining},
   quotes:batch.quotes.map(q=>el('exclude').checked?{...q,enabled:false}:q)});
  add(out,'h3',{HOLD:'Hold for review',IN_HOUSE:'Make in-house',PRINT_ON_DEMAND:'Review Printify overflow'}[decision.route]);
  add(out,'p',batch.line.quantity+' × '+batch.line.variant+' · '+words(decision.reason));
  for(const row of rows){
   const card=add(out,'article','');
   add(card,'h3',(row.title||'Variant '+row.variantId)+' · '+words(row.status));
   add(card,'small',row.key+' · revision '+row.revision);
   const e=estimates.find(item=>item.key===row.key);
   if(!e){add(card,'p','No estimate');continue}
   if(decision.selectionKey===row.key)add(card,'strong',' · Suggested for review');
   add(card,'p','Revenue '+money(e.revenue)+' · Costs '+money(e.total)+' · Profit '+money(e.profit)+' · Margin '+(e.marginBps/100).toFixed(2)+'%');
   add(card,'p','Supplier due '+money(e.dueCad)+' · Funding gap '+money(e.cashGap)+' · Fees '+money(e.fees));
   add(card,'p','Artwork: '+words(e.artwork)+' · Minimum profit and margin '+(e.marginApproved?'met':'not met'));
  }
 }catch{add(out,'p','No recommendation. Check capacity, snapshot dates, variant references and quote expiry.')}
}
function load(input,label){
 if(!Number.isSafeInteger(input.workshop.remaining)||typeof input.workshop.available!=='boolean'||
  !Array.isArray(input.quotes)||input.quotes.length>500||!Array.isArray(input.previous??[])||
  !(input.previous===undefined||input.previous.length<=500))throw Error();
 review(input);
 batch=input;
 el('remaining').value=input.workshop.remaining;
 el('pause').checked=!input.workshop.available;
 el('exclude').checked=false;
 el('controls').hidden=false;
 el('source').textContent=label+' · CAD · '+new Date(input.snapshot.observedAt).toLocaleString();
 paint();
}
let revision=0;
el('example').onclick=()=>{revision++;load(example(),'Synthetic example')};
el('download').onclick=()=>{
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(example(),null,2)],{type:'application/json'}));
 a.download='example-mugs.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
el('controls').oninput=paint;
el('file').onchange=async event=>{
 const file=event.target.files[0];
 if(!file)return;
 const current=++revision;
 batch=null;el('controls').hidden=true;el('report').replaceChildren();el('source').textContent='Reading…';
 event.target.value='';
 try{
  if(file.size>1000000)throw Error();
  const data=JSON.parse(await file.text());
  if(current===revision)load(data,'Local plan');
 }catch{if(current===revision)el('source').textContent='Unable to review this file. Check the example format, amounts, dates and size.'}
};
document.addEventListener('visibilitychange',paint);
setInterval(paint,30000);
async function api(options={}){
 const response=await fetch(endpoint,{credentials:'same-origin',cache:'no-store',redirect:'error',...options});
 const data=await response.json();
 if(!response.ok||data.dispatchAllowed!==false)throw Error(data.error||'UNAVAILABLE');
 return data;
}
el('lookup').onsubmit=async event=>{
 event.preventDefault();
 const out=el('catalogue');
 el('verify').disabled=true;
 out.textContent='Checking selection…';
 try{
  const selected=el('variants').value.split(',').map(s=>s.trim());
  if(!selected.every(s=>/^[1-9][0-9]*$/.test(s)))throw Error();
  const body=JSON.stringify({blueprint:Number(el('blueprint').value),provider:Number(el('provider').value),selected:selected.map(Number)});
  const {snapshot}=await api({method:'POST',headers:{'Content-Type':'application/json'},body});
  const rows=stage(snapshot,[],snapshot.observedAt);
  out.replaceChildren();
  for(const row of rows)add(out,'p',row.key+' · '+(row.title||'Missing')+' · '+words(row.status));
 }catch(e){out.textContent=e.message==='ACCESS_DENIED'?'Access denied. Check token expiry, shops.read and catalog.read.':'Selection unverified. Check admin access, shop configuration and up to 50 distinct variant IDs.'}
 finally{el('verify').disabled=false}
};
try{
 const data=await api();
 el('status').textContent='Planning only · No live orders';
 el('panel').hidden=false;
 import('/assets/printing/studio.js?v=14').then(m=>m.mount(api)).catch(()=>el('studio').textContent='Private studio unavailable. Reload to try again.');
 const status=el('connection');
 status.textContent=!data.tokenPresent?'API token missing':!data.shopPresent?'Shop name or ID missing':
   !data.enabled?'Printify reads off':'Verifying Printify shop…';
 if(data.enabled){
  try{
   const result=await api({method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"discover"}'});
   if(!Number.isSafeInteger(result.shopId)||result.channel!=='custom_integration')throw Error();
   status.textContent='Printify shop verified · Shop ID '+result.shopId+' · Custom API integration';
   el('verify').disabled=false;
  }catch(e){
   status.textContent=({
    DUPLICATE_NAME:'Multiple matches. Set PRINTIFY_SHOP_ID.',
    SHOP_MISMATCH:'Check Printify shop name and ID.',
    WRONG_CHANNEL:'Shop needs a custom API integration.',
    ACCESS_DENIED:'Access denied. Check token expiry and shops.read.',
    RATE_LIMITED:'Printify rate limit reached. Try later.'
   })[e.message]||'Shop unverified · '+words(/^[A-Z_]+$/.test(e.message)?e.message:'UNAVAILABLE');
  }
 }
}catch{el('status').textContent='Administrator access required or service unavailable. Return to Admin and sign in.'}
