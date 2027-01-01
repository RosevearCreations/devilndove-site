export function mountAllocation(host,post){
 const box=document.createElement('section');
 box.innerHTML='<h2>Shared planning allocations</h2><p>Allocate up to four workshop print lines from one recorded pending-order plan. Active allocations expire with their plan and count against shared planning capacity. This does not reserve inventory, change a payment or authorize production.</p><fieldset><div class="row"><label>Pending order ID<input type="number" min="1" step="1"></label><button>Read planning allocations</button><button disabled>Allocate workshop units</button><button disabled>Release planning allocation</button></div><p role="status"></p><ul></ul></fieldset>';
 host.append(box);
 const fields=box.querySelector('fieldset'),input=box.querySelector('input'),[read,allocate,release]=box.querySelectorAll('button'),out=box.querySelector('[role=status]'),list=box.querySelector('ul');
 let state;
 function reset(){state=null;allocate.disabled=release.disabled=true;list.replaceChildren();out.textContent=''}
 input.oninput=reset;
 async function run(mode){
  if(!input.reportValidity()||!input.valueAsNumber)return;
  fields.disabled=true;
  try{
   const data={action:'commitment',mode,orderId:input.valueAsNumber};
   if(mode!=='allocationRead'){if(!state)return;data.version=state.version}
   const x=await post(data);state=x;
   list.replaceChildren();
   for(const p of x.policies){
    const li=document.createElement('li');li.textContent=p.type+' · '+p.allocated+' allocated / '+p.limit+' planned units · '+(p.available?p.remaining+' remaining':'paused');list.append(li);
   }
   out.textContent=x.allocation?(x.allocation.current?'Private planning allocation active.':'Allocation evidence changed; release or review.')+' Expires '+new Date(x.allocation.expires).toLocaleString():'No active planning allocation for this order.'+(x.eligible?'':' No current eligible plan or sufficient remaining capacity.');
   allocate.disabled=!!x.allocation||!x.eligible;release.disabled=!x.allocation;
  }catch(e){reset();out.textContent={PLAN_REVIEW:'A current recorded pending order with no more than four workshop print lines is required.',NO_WORKSHOP_LINES:'The plan has no workshop print lines.',CAPACITY_REVIEW:'Shared capacity does not cover this plan.',RELEASE_PRIOR:'Release the previous allocation first.',ALLOCATION_LIMIT:'Planning ledger limit reached; review existing capacity records before continuing.',RELOAD:'Another operator changed the ledger. Read it again.'}[e.message]||'Unable to verify planning allocations.'}
  finally{fields.disabled=false}
 }
 read.onclick=()=>run('allocationRead');allocate.onclick=()=>run('allocate');release.onclick=()=>run('releaseAllocation');
}
