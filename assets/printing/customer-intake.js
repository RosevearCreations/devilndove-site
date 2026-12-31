// This optional control is mounted only when the private intake service explicitly enables it.
export async function mount(form){
 const endpoint='/api/custom-request-reference-upload?mode=private-print';
 const result=await fetch(endpoint,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>null);
 if(!result?.enabled)return null;
 const section=document.createElement('fieldset');
 section.innerHTML='<legend>Private print artwork (optional)</legend><p>Choose one 8-bit RGB/RGBA PNG, up to 8 MiB and 16 megapixels. No purchase or print approval is made. Keep your original. Do not put this file into the separate reference-photo upload.</p><label>Private artwork <input type="file" accept="image/png"></label><label><input type="checkbox"> I have permission to provide this artwork for private print review.</label>';
 const submit=form.querySelector('[type=submit]');if(submit)submit.before(section);else form.append(section);
 const [file,rights]=section.querySelectorAll('input');
 file.onchange=()=>{rights.required=!!file.files.length;rights.checked=false};
 form.addEventListener('reset',()=>{rights.required=false});
 return {
  async upload(data){
   const chosen=file.files[0];
   if(!chosen)return '';
   if(!rights.checked||chosen.type!=='image/png'||chosen.size<1||chosen.size>8*1048576)return ' Private artwork not uploaded; check the PNG and rights.';
   try{
    const response=await fetch(endpoint,{method:'POST',body:chosen,headers:{'Content-Type':'image/png','X-Print-Request':data.request_key,'X-Print-Token':data.upload_token,'X-Print-Rights':'attested'},credentials:'same-origin',redirect:'error',cache:'no-store'});
    const reply=await response.json();
    if(!response.ok||!reply.ok||!reply.recorded)throw Error();
    return ' Private print artwork received for review.';
   }catch{return ' Private print artwork not confirmed; written request was saved. Contact the workshop with the request reference.'}
  }
 };
}
