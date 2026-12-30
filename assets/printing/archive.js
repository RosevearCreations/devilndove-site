const messages={MATCH_REQUIRED:'Record the product match first.',WRONG_FILE:'Choose the exact matched file.',
 STORAGE_UNAVAILABLE:'Private storage unavailable.',FILE_REQUIRED:'Store both files first.',INDEPENDENT_CHECK:'Another administrator must verify both matching files.',
 RECHECK:'Read the archive again before continuing.',SIZE:'Choose a file within the size limit.'};
async function digest(file,limit){
 if(!file?.size||file.size>limit*1048576)throw Error('SIZE');
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
}
export function mountArchive(host,types){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Private artwork archive</h2>
 <p>Use the design ID and revision above. Only Store sends a file to private storage. Each matched file is write-once. Keep your own backups. Downloads use .bin for safety. Restore the known original extension before opening trusted files.</p>
 <fieldset><div class="row"><label>Archive product<select></select></label><button data-mode="status">Read archive</button></div>
 <label>Matched original (32 MiB maximum)<input type="file"></label>
 <div class="row"><button data-mode="store" data-part="original">Store original</button><button data-mode="download" data-part="original">Download original</button></div>
 <label>Matched print (12 MiB maximum)<input type="file" accept="image/png"></label>
 <div class="row"><button data-mode="store" data-part="print">Store print copy</button><button data-mode="download" data-part="print">Download print copy</button></div>
 <p>A different administrator must inspect both files and confirm usage rights. Choose the inspected files above to verify their fingerprints. This review cannot release production.</p>
 <label><input type="checkbox"> I checked both files and the rights to use them.</label>
 <div class="row"><button data-mode="approve">Confirm rights review</button><button data-mode="hold">Place rights hold</button></div></fieldset>
 <p role="status"></p><ol></ol>`;
 host.append(box);
 const [original,print,check]=box.querySelectorAll('input'),product=box.querySelector('select'),fields=box.querySelector('fieldset');
 const design=document.getElementById('design'),revision=document.getElementById('rev'),status=box.querySelector('p[role]'),log=box.querySelector('ol');
 for(const [value,label] of Object.entries(types))product.add(new Option(label,value));
 let state,identity;
 const key=()=>[design.value.trim(),revision.value.trim(),product.value].join('.');
 const refresh=()=>{
  for(const button of box.querySelectorAll('button')){
   const {mode,part}=button.dataset;
   button.disabled=mode!=='status'&&(!state||identity!==key()||(mode==='store'?state[part]||!(part==='print'?print:original).files.length:
    mode==='download'?!state[part]:!state.original||!state.print||mode==='approve'&&(!check.checked||!state.independent||!original.files.length||!print.files.length)));
  }
 };
 const clear=()=>{state=null;original.value=print.value='';check.checked=false;status.textContent='Read the archive for this selection.';log.replaceChildren();refresh()};
 for(const el of [design,revision,product,document.getElementById('mate')])el.addEventListener('input',clear);
 for(const el of [original,print])el.onchange=()=>{check.checked=false;refresh()};
 check.onchange=refresh;
 clear();
 for(const button of box.querySelectorAll('button'))button.onclick=async()=>{
  if(button.disabled)return;
  const {mode,part}=button.dataset,current=key();
  if(mode!=='status'&&current!==identity)return clear();
  const headers={'Content-Type':'application/octet-stream','X-Print-Design':design.value.trim(),'X-Print-Revision':revision.value.trim(),'X-Print-Type':product.value,'X-Print-Mode':mode};
  if(part)headers['X-Print-File']=part;
  fields.disabled=true;status.textContent='Checking private archive…';
  try{
   let body;
   if(mode==='store'){
    body=(part==='print'?print:original).files[0];
    headers['X-Print-Digest']=await digest(body,part==='print'?12:32);
   }
   if(mode==='approve'||mode==='hold')headers['X-Print-Version']=String(state.version);
   if(mode==='approve'){
    headers['X-Print-Original']=await digest(original.files[0],32);
    headers['X-Print-Print']=await digest(print.files[0],12);
   }
   if(current!==key())return;
   const response=await fetch('/api/admin/workshop-capacity',{method:'POST',headers,body,credentials:'same-origin',redirect:'error',cache:'no-store'});
   if(current!==key())return;
   if(mode==='download'&&response.ok&&response.headers.get('Content-Type')==='application/octet-stream'){
    const blob=await response.blob();
    if(current!==key())return;
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=current+'-'+part+'.bin';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);status.textContent='Private download requested.';return;
   }
   const result=await response.json();
   if(current!==key())return;
   if(!response.ok||result.dispatchAllowed!==false)throw Error(result.error);
   state=result;identity=current;check.checked=false;
   status.textContent=current+' · Original '+(state.original?'stored':'missing')+' · Print '+(state.print?'stored':'missing')+' · Rights '+state.rights+
    (state.original&&state.print&&!state.independent?' · A separate reviewer is required.':'');
   log.replaceChildren();
   for(const event of result.history){const li=document.createElement('li');li.textContent=new Date(event.at).toLocaleString()+' · '+event.mode;log.append(li)}
  }catch(e){if(current===key()){clear();status.textContent=messages[e.message]||'Archive unavailable. Check the design and read again.'}}
  finally{fields.disabled=false;refresh()}
 };
}
