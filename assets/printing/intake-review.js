export function mountIntakeReview(host){
 const box=document.createElement('section');
 box.innerHTML='<h2>Private customer print artwork</h2><p>Use the numeric Custom Request ID, not a customer name. Files are for rights and print-quality review only. Downloads are inert .bin attachments; inspect in a trusted offline viewer.</p><fieldset><div class="row"><label>Custom request ID<input type="number" min="1" step="1"></label><button>Read private artwork</button><button disabled>Download artwork</button></div></fieldset><p role="status"></p>';
 host.append(box);
 const fields=box.querySelector('fieldset'),order=box.querySelector('input'),[read,download]=box.querySelectorAll('button'),out=box.querySelector('[role=status]');
 let checked;
 order.oninput=()=>{checked=null;download.disabled=true;out.textContent=''};
 async function run(mode){
  if(!order.reportValidity()||!order.valueAsNumber)return;
  const requestId=order.valueAsNumber;
  if(mode==='download'&&checked!==requestId)return;
  fields.disabled=true;
  try{
   const response=await fetch('/api/custom-request-reference-upload?mode=review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,requestId}),credentials:'same-origin',redirect:'error',cache:'no-store'});
   if(mode==='download'&&response.ok&&response.headers.get('Content-Type')==='application/octet-stream'){
    const blob=await response.blob(),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='request-'+requestId+'-artwork.bin';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);out.textContent='Private download requested.';return;
   }
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error);
   checked=result.record?requestId:null;download.disabled=!checked;
   out.textContent=result.record?result.record.width+' × '+result.record.height+' px · '+result.record.bytes+' bytes · Customer rights attestation received; review required.':'No private print artwork recorded.';
  }catch{checked=null;download.disabled=true;out.textContent='Private artwork unavailable. Check the request and private storage.'}
  finally{fields.disabled=false}
 }
 read.onclick=()=>run('status');download.onclick=()=>run('download');
}
