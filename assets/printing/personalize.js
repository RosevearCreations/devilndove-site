import {decode} from './proof.js?v=3';

// Browser-only copy. The customer text and pixels do not enter draft records or provider requests.
export function mountPersonalization(host,types){
 const box=document.createElement('section');
 box.innerHTML=`<h2>Personalize a print copy</h2>
 <p>Use a PNG with enough clear space for the lettering. The original stays unchanged. The text and image stay in this tab until you download the new file. Keep the copy private.</p>
 <label>Source PNG for lettering<input type="file" accept="image/png"></label>
 <div class="proof-grid"><label>Product for lettering<select></select></label>
 <label>Short text<input maxlength="60" autocomplete="off" spellcheck="false"></label>
 <label>Lettering size (px)<input type="number" min="8" max="2000" step="1" value="64" required></label>
 <label>Text centre across (%)<input type="number" min="0" max="100" step="1" value="50" required></label>
 <label>Text baseline down (%)<input type="number" min="0" max="100" step="1" value="90" required></label>
 <label>Lettering colour<input type="color" value="#301d40"></label></div>
 <p>Position is measured within the image. Check legibility and keep the lettering clear of eyes, wings and edges.</p>
 <div class="row"><button>Preview lettering</button><button disabled>Download private PNG</button><button class="secondary">Clear lettering</button></div>
 <p role="status"></p><canvas hidden class="proof-preview" aria-label="Personalized print copy"></canvas>`;
 document.getElementById('inspectProof').closest('section').before(box);
 const [source,words,size,x,y,colour]=box.querySelectorAll('input');
 const [preview,download,clear]=box.querySelectorAll('button'),type=box.querySelector('select');
 const canvas=box.querySelector('canvas'),status=box.querySelector('[role=status]');
 for(const [value,label] of Object.entries(types))type.add(new Option(label,value));
 let generation=0,blob;
 function reset(){
  generation++;blob=null;canvas.width=canvas.height=1;canvas.hidden=true;download.disabled=true;status.textContent='';
 }
 box.oninput=reset;
 type.onchange=()=>{
  reset();y.value=({hat:75,mug:85,tumbler:85,sticker:80,decal:80,tile:88,canvas:92,poster:92})[type.value]||90;
 };
 clear.onclick=()=>{reset();source.value=words.value=''};
 preview.onclick=async()=>{
  reset();const ticket=generation;
  const label=words.value.trim();
  if(!label||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(label)){status.textContent='Enter a single line of text.';return}
  if(![size,x,y].every(field=>field.reportValidity()))return;
  let bitmap;
  try{
   const art=await decode(source.files[0]);bitmap=art.bitmap;
   if(ticket!==generation)return;
   canvas.width=art.width;canvas.height=art.height;
   const ctx=canvas.getContext('2d');
   ctx.font='bold '+size.valueAsNumber+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='alphabetic';
   const cx=Math.round(art.width*x.valueAsNumber/100),cy=Math.round(art.height*y.valueAsNumber/100);
   const m=ctx.measureText(label);
   if(cx-m.actualBoundingBoxLeft<1||cx+m.actualBoundingBoxRight>=art.width||
      cy-m.actualBoundingBoxAscent<1||cy+m.actualBoundingBoxDescent>=art.height){
    status.textContent='Lettering crosses an edge. Reduce the size or move the text inward.';return;
   }
   ctx.drawImage(bitmap,0,0);ctx.fillStyle=colour.value;ctx.fillText(label,cx,cy);
   const data=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   if(ticket!==generation)return;
   if(!data||data.size>12582912){status.textContent='The finished PNG exceeds the review limit. Use a smaller source.';return}
   blob=data;canvas.hidden=false;download.disabled=false;
   status.textContent=types[type.value]+' · '+art.width+' × '+art.height+' px. Download this copy and select it as the print PNG in a new revision. Keep the source as your original.';
  }catch(e){if(ticket===generation)status.textContent=e.constructor===Error?e.message:'Unable to read this image.'}
  finally{bitmap?.close()}
 };
 download.onclick=()=>{
  if(!blob)return;
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.download='private-'+type.value+'-print.png';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
 };
 window.addEventListener('pagehide',()=>clear.click());
}
