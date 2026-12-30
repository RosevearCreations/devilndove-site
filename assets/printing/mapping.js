const errors={
 PROOF_REQUIRED:'Save an artwork and cost review first.',WRONG_FILE:'This PNG differs from the reviewed print file.',
 MATCH_CONFLICT:'This revision is already linked. Make a new revision to change the match.',
 MATCH_REQUIRED:'Record the product match first.',PRODUCT_CHANGED:'Check the product ID, exact SKU and retail price against the store.',
 LINE_CHANGED:'Order line, product, SKU, quantity or price differs. Review the order.',
 LINE_CONFLICT:'Another revision is already recorded for this line.',REVIEW_HOLD:'Resolve all review holds first.',
 INPUT:'Check the design, revision, product and identifiers.',FILE:'Choose both files. The original must be at most 32 MiB and the print PNG at most 12 MiB.'
};
async function fingerprint(file,limit){
 if(!file?.size||file.size>limit*1024*1024)throw Error('FILE');
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
  b=>b.toString(16).padStart(2,'0')).join('');
}
export function mountMapping(host,post,types){
 const panel=document.createElement('section');
 panel.innerHTML=`<h2>Match artwork to a store product</h2>
 <p>Use the design ID and revision at the top of the studio. Keep the original file in private storage. Only fingerprints are sent. Confirm the design and rights yourself before recording the match.</p>
 <fieldset><div class="row"><label>Reviewed product<select></select></label><button>Read match</button></div>
 <div class="row"><label>Store product ID<input type="number" min="1"></label><label>Store SKU<input maxlength="100"></label></div>
 <div class="row"><label>Original artwork<input type="file"></label><label>Reviewed print PNG<input type="file" accept="image/png"></label></div>
 <div class="row"><button>Compare artwork and SKU</button><button disabled>Record private match</button></div>
 <h3>Workshop order line</h3><p>Check a paid order against this revision. Saving a snapshot locks this private record to one line. No order, stock or shipping changes are made.</p>
 <div class="row"><label>Order number (internal ID)<input type="number" min="1"></label><label>Order line ID<input type="number" min="1"></label></div>
 <div class="row"><button>Compare order line</button><button disabled>Save line snapshot</button></div></fieldset>
 <p class="receipt" role="status"></p>`;
 host.append(panel);
 const form=panel.querySelector('fieldset'),out=panel.querySelector('[role=status]'),select=form.querySelector('select');
 const [product,sku,source,print,order,line]=form.querySelectorAll('input');
 const [inspect,compare,link,check,freeze]=form.querySelectorAll('button');
 for(const [type,name] of Object.entries(types))select.add(new Option(name,type));
 const ref=id=>document.getElementById(id).value.trim().toLowerCase();
 let serial=0;
 function clear(){serial++;out.textContent='';link.disabled=freeze.disabled=true}
 function reset(){clear();for(const field of form.querySelectorAll('input'))field.value=''}
 form.oninput=clear;select.onchange=reset;
 for(const id of ['mate','design','rev'])document.getElementById(id).addEventListener('input',reset);
 async function run(mode){
  clear();const ticket=serial;
  const request={action:'mapping',design:ref('design'),revision:ref('rev'),type:select.value,mode};
  form.disabled=true;out.textContent='Checking private records…';
  try{
   if(mode==='match'||mode==='record'){
    request.product=product.valueAsNumber;request.sku=sku.value.trim();
    request.original=await fingerprint(source.files[0],32);
    request.print=await fingerprint(print.files[0],12);
   }else if(mode!=='inspect'){
    request.orderId=order.valueAsNumber;request.line=line.valueAsNumber;
   }
   if(ticket!==serial)return;
   const r=await post(request);
   if(ticket!==serial)return;
   const details=[request.design+' / '+request.revision+' / '+types[request.type],
    [r.colour,r.size,r.area,r.route].filter(Boolean).join(' · '),
    r.units+' units · CAD $'+(r.price/100).toFixed(2)+' each',
    r.match?'Product '+r.match.product+' · '+r.match.sku:'No stored match'];
   if(mode==='match'||mode==='record'){
    details.push(r.sameFile?'Original and print files are identical.':'Separate original and reviewed print file.',
     r.recorded?'Private match recorded.':'Print fingerprint and SKU match. Confirm rights and identity before recording.');
    link.disabled=r.recorded;
   }
   if(request.line){
    details.push('Order '+r.orderId+' · Line '+r.line+' · '+r.stage,
     r.frozen?'Snapshot already on file.':r.holds.length?'Snapshot on hold.':'Line matches. Review before saving.');
    freeze.disabled=r.frozen||r.holds.length>0;
   }
   out.textContent=[...details,...r.holds,'Private evidence only. Production is not authorized.'].join('\n');
  }catch(e){if(ticket===serial)out.textContent=errors[e.message]||'Unable to confirm. Recheck the saved record before retrying.'}
  finally{form.disabled=false}
 }
 for(const [button,mode] of [[inspect,'inspect'],[compare,'match'],[link,'record'],[check,'check'],[freeze,'freeze']])
  button.onclick=()=>run(mode);
}
