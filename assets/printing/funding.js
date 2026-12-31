const cash=n=>'CAD '+(n/100).toFixed(2);
const add=(p,tag,t)=>{const e=document.createElement(tag);e.textContent=t;p.append(e);return e};
export function mountFunding(host,post){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Supplier funding review</h2>
 <p>Use a paid Canadian order and up to four exact matched Printify lines. Declare a budget set aside for this order only. Enter a current supplier unit quote and tax in the supplier's currency. Shipping comes from the saved catalogue. Use 1 for CAD or the current CAD-per-USD exchange rate. The review is private, and cannot reserve or spend funds or send artwork.</p>
 <fieldset class="funding-board"><div class="row"><button>Read recorded funding reviews</button><button disabled>Next funding reviews</button></div>
 <p role="status"></p><div class="board-rows"></div></fieldset>
 <fieldset class="funding-order"><div class="row"><label>Paid order ID<input type="number" min="1" step="1"></label>
 <button>Read funding review</button></div>
 <label>Declared funds for this order (CAD)<input type="number" min="0" step=".01" max="10000000"></label>
 <div class="quotes"></div><div class="row"><button>Add supplier line</button><button>Estimate funding</button><button disabled>Record funding proposal</button></div>
 <div class="row"><button disabled>Second administrator approves review</button><button disabled>Place funding hold</button></div></fieldset>
 <p class="receipt" role="status"></p>`;
 host.append(box);
 const fields=box.querySelector('.funding-order'),[order,budget]=fields.querySelectorAll('input'),rows=box.querySelector('.quotes'),out=box.querySelector('.receipt');
 const [load,more,estimate,record,approve,hold]=fields.querySelectorAll('button');
 let plan,state;
 const update=()=>{record.disabled=!plan;approve.disabled=!(state?.independent&&state?.current&&!state?.review.shortfall&&state?.state!=='approve');hold.disabled=!state||state.state==='hold'};
 function row(){
  if(rows.children.length===4)return;
  const card=add(rows,'article','');
  card.innerHTML=`<div class="proof-grid"><label>Order line ID<input type="number" min="1" step="1" required></label><label>Matched design.revision.type<input maxlength="120" required></label>
  <label>Supplier unit cost<input type="number" min=".01" max="10000000" step=".01" required></label>
  <label>Supplier tax for this line<input type="number" min="0" max="10000000" step=".01" value="0" required></label>
  <label>CAD per supplier currency unit<input type="number" min=".000001" max="10" step=".000001" value="1" required></label></div>
  <button>Remove supplier line</button>`;
  card.querySelector('button').onclick=()=>{card.remove();plan=null;more.disabled=false;update()};
  more.disabled=rows.children.length>=4;plan=null;update();
 }
 more.onclick=row;row();
 order.oninput=()=>{state=plan=null;out.textContent='';update()};
 budget.oninput=rows.oninput=()=>{plan=null;update()};
 async function run(mode){
  if(!order.reportValidity()||!order.valueAsNumber)return;
  fields.disabled=true;board.disabled=true;
  try{
   const data={action:'funding',mode,orderId:order.valueAsNumber};
   if(mode==='estimate'){
    if(!budget.reportValidity()||budget.value==='')throw Error('INPUT');
    const at=Date.now();
    data.budget=Math.round(budget.valueAsNumber*100);data.entries=[...rows.children].map(card=>{
     const values=[...card.querySelectorAll('input')];
     if(!values.every(i=>i.reportValidity()))throw Error('INPUT');
     const [line,source,unit,tax,fx]=values;
     return {line:line.valueAsNumber,source:source.value.trim(),unitCost:Math.round(unit.valueAsNumber*100),supplierTax:Math.round(tax.valueAsNumber*100),
      fxMicros:Math.round(fx.valueAsNumber*1000000),quoteAt:at,fxAt:at};
    });
   }
   if(mode==='propose'||mode==='replace'){
    if(!plan)return;
    if(state){
     if(state.state!=='hold'&&state.current)throw Error('ALREADY_PROPOSED');
     data.mode='replace';data.version=state.version;
    }
    Object.assign(data,plan);
   }
   if(['approve','hold'].includes(mode)){if(!state)return;data.version=state.version}
   const result=await post(data);
   if(mode==='estimate'){
    plan=result.review.shortfall?null:{budget:data.budget,entries:data.entries};
    out.textContent='Funding estimate · '+cash(result.review.total)+' due · '+cash(result.review.shortfall)+' shortfall. '+(plan?'Record the private proposal.':'Review the budget.');
   }else{
    state=result;plan=null;
    if(result.saved){list.replaceChildren();next.disabled=true;status.textContent='Review changed. Read recorded funding reviews again.';}
    out.textContent='Funding review '+result.revision+' · '+result.state+' · '+cash(result.review.total)+' due · '+cash(result.review.shortfall)+' shortfall'+
      (result.current===false?' · evidence needs refresh':'')+' · no supplier authority';
   }
  }catch(e){plan=null;if(mode==='read')state=null;
   out.textContent={PROPOSAL_REQUIRED:'No recorded proposal for this order. Estimate funding first.',FUNDING_REVIEW:'Check the paid order, exact matched artwork, current supplier variant, quote, currency, rights and margin.',FUNDING_SHORTFALL:'The declared funds do not cover the quote.',APPROVAL_REVIEW:'A separate administrator must confirm the current evidence and sufficient funds.',ALREADY_PROPOSED:'Place a hold or reconcile the expired review before replacing it.',RELOAD:'Read the funding review again.',INPUT:'Check the fields.'}[e.message]||'Unable to verify funding review.'}
  finally{fields.disabled=false;board.disabled=false;update()}
 }
 const board=box.querySelector('.funding-board'),[browse,next]=board.querySelectorAll('button'),list=board.querySelector('.board-rows'),status=board.querySelector('[role=status]');
 let cursor='';
 async function page(after){
  board.disabled=true;fields.disabled=true;next.disabled=true;status.textContent='Reading private funding reviews…';
  try{
   const result=await post({action:'funding',mode:'board',after});
   list.replaceChildren();cursor=result.next;next.disabled=!cursor;
   for(const row of result.records){
    const card=add(list,'article','');
    add(card,'h3','Order '+row.orderId+' · '+({proposed:'Proposed',approve:'Approved review',hold:'Held'})[row.state]);
    add(card,'p',cash(row.due)+' recorded due · '+cash(row.budget)+' declared funds'+(row.expired?' · expired':''));
    const open=add(card,'button','Recheck order '+row.orderId);
    open.onclick=()=>{order.value=String(row.orderId);order.oninput();run('read')};
   }
   status.textContent=result.records.length+(result.records.length===1?' recorded review':' recorded reviews')+' on this page. Recheck each order for current evidence. No funds are reserved.';
  }catch{status.textContent='Unable to read funding reviews.';list.replaceChildren()}
  finally{board.disabled=false;fields.disabled=false}
 }
 browse.onclick=()=>page('');next.onclick=()=>page(cursor);
 load.onclick=()=>run('read');estimate.onclick=()=>run('estimate');record.onclick=()=>run('propose');approve.onclick=()=>run('approve');hold.onclick=()=>run('hold');
}
