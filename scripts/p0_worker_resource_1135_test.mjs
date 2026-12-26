import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/admin/amazon-link-preview.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../functions/_middleware.js',import.meta.url),'utf8');
const stream=source.slice(source.indexOf('function streamFastPage('),source.indexOf('async function finish('));
assert.match(stream,/new HTMLRewriter\(\)/);
assert.doesNotMatch(stream,/response\.(?:clone|text)\(/);
assert.equal((stream.match(/\.transform\(/g)||[]).length,1);
assert.match(stream,/cspForNonce\(nonce\)/);
assert.match(source,/replace\(\/\\\/index\\\.html\$\/i, '\/'\)/);
assert.match(source,/X-DND-Render-Engine/);
const db={prepare(sql){return {bind(){return this},first:async()=>({user_id:1,resolved_user_id:1,is_active:1,role:'admin'}),run:async()=>({success:true})}}};
const req=(url='https://www.amazon.ca/dp/B0BTJF9CDT',auth=true)=>new Request('https://devilndove.com/api/admin/amazon-link-preview',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer local-test'}:{})},body:JSON.stringify({amazon_url:url,source_type:'supply'})});
const originalFetch=globalThis.fetch;
let calls=0,cancelled=false;
try {
  globalThis.fetch=async()=>{calls++;let chunks=0;return new Response(new ReadableStream({pull(c){chunks++;c.enqueue(new TextEncoder().encode(chunks===1?'<html><head><meta property="og:title" content="Test supply"><meta property="og:image" content="https://images.example.com/test.jpg"></head>':'x'.repeat(32768)))},cancel(){cancelled=true}}),{headers:{'Content-Type':'text/html','Content-Length':'3000000'}})};
  const result=await onRequestPost({request:req(),env:{DB:db}});
  const data=await result.json();
  assert.equal(result.status,200);assert.equal(data.draft.item_name,'Test supply');assert.equal(data.asin,'B0BTJF9CDT');assert.equal(calls,1);assert.equal(cancelled,true);
  assert.equal((await onRequestPost({request:req(undefined,false),env:{DB:db}})).status,401);
  assert.equal((await onRequestPost({request:req('http://www.amazon.ca/dp/B0BTJF9CDT'),env:{DB:db}})).status,400);
  calls=0;globalThis.fetch=async()=>{calls++;return new Response(null,{status:302,headers:{Location:'https://example.com/private'}})};
  assert.equal((await onRequestPost({request:req(),env:{DB:db}})).status,502);assert.equal(calls,1);
  globalThis.fetch=async()=>new Response('<html>'+ '<'.repeat(120000));
  const malformed=await onRequestPost({request:req(),env:{DB:db}});
  assert.equal(malformed.status,200);assert.equal((await malformed.json()).draft.item_name,'');
  let stopped=false,fragments=0;
  globalThis.fetch=async()=>new Response(new ReadableStream({
    pull(c){fragments++;c.enqueue(new Uint8Array([65]))},
    cancel(){stopped=true}
  }));
  const tiny=await onRequestPost({request:req(),env:{DB:db}});
  assert.equal(tiny.status,502);
  assert.equal(stopped,true);
  assert.ok(fragments<=257);
  assert.equal((await tiny.json()).asin,'B0BTJF9CDT');
  const ld=name=>'<script type="application/ld+json">'+JSON.stringify({'@type':'Product',name})+'</script>';
  globalThis.fetch=async()=>new Response(ld('First product')+ld('Later product'));
  const valid=await onRequestPost({request:req(),env:{DB:db}});
  assert.equal((await valid.json()).draft.item_name,'First product');
  // Syndicated pages can include multiple unrelated prices and currencies.
  const priceDraft=async(offers,suffix='')=>{
    const item={'@type':'Product',name:'Synthetic maple blanks',offers};
    globalThis.fetch=async()=>new Response('<script type="application/ld+json">'+JSON.stringify(item)+'</script>'+suffix);
    const result=await onRequestPost({request:req(),env:{DB:db}});
    assert.equal(result.status,200);
    return (await result.json()).draft;
  };
  const other='<script type="application/ld+json">{"@type":"Product","offers":{"priceCurrency":"CAD","price":"39.99"}}</script>';
  assert.equal((await priceDraft({price:'14.25'},other)).current_price_cents,0,'never borrow CAD from another listing');
  assert.equal((await priceDraft([],other)).current_price_cents,0);
  assert.equal((await priceDraft([{price:'7.25'},{priceCurrency:'CAD'}])).current_price_cents,0);
  assert.equal((await priceDraft({price:'14.25',priceCurrency:'cad'})).current_price_cents,1425);
  assert.equal((await priceDraft({price:'9.99',priceCurrency:'USD'},other)).current_price_cents,0);
  assert.equal((await priceDraft({lowPrice:'5',highPrice:'60',priceCurrency:'CAD'})).current_price_cents,0);
  for(const price of ['3.555',true,'1e9',-4,'9999999999999999999']){
    assert.equal((await priceDraft({price,priceCurrency:'CAD'})).current_price_cents,0);
  }
} finally {globalThis.fetch=originalFetch;}
console.log('P0 #1135 bounded preview, redirect denial, authorization, cancellation and streaming source checks PASS');

const pwa=readFileSync(new URL('../public/js/pwa-platform.js',import.meta.url),'utf8');
let listeners=0;
const browser={window:{},document:{readyState:'loading',addEventListener(){listeners++;}}};
vm.runInNewContext(pwa,browser);
const pwaInstance=browser.window.DNDPWA;
vm.runInNewContext(pwa,browser);
assert.equal(browser.window.DNDPWA,pwaInstance);
assert.equal(listeners,1);
const inventory=readFileSync(new URL('../public/js/admin-site-item-inventory.js',import.meta.url),'utf8');
const load=inventory.slice(inventory.indexOf('async function loadList('),inventory.indexOf('function readEditableRowPayload'));
assert.match(load,/queuedListRefresh=listLoadPromise\.then/);
assert.match(load,/requestedPage!==inventoryPage/);
console.log('P0 #1135 duplicate PWA initialization and inventory refresh source checks PASS');

const previewSource=inventory.slice(inventory.indexOf('let pendingAmazonPreview='),inventory.indexOf('function updateSiteInventoryImagePreview'));
const fields={
 siteInventoryAmazonImportUrl:{value:'https://www.amazon.ca/dp/B0BTJF9CDT'},
 siteInventoryAmazonImportType:{value:'supply'},
 siteInventoryAmazonPreviewButton:{disabled:false}
};
const pending=[],applied=[],messages=[];
const preview=vm.runInNewContext(previewSource+';({previewAmazonLink,cancelAmazonPreview})',{
 AbortController, document:{getElementById:id=>fields[id]},
 window:{DDAuth:{apiFetch:(_,options)=>new Promise((resolve,reject)=>pending.push({options,resolve,reject}))}},
 setAmazonLinkPreviewStatus:message=>messages.push(message),readApiPayload:async data=>data,
 applyAmazonDraft:draft=>applied.push(draft.item_name)
});
const first=preview.previewAmazonLink();
await preview.previewAmazonLink();
assert.equal(pending.length,1,'Enter while busy must not duplicate the POST');
preview.cancelAmazonPreview();
assert.equal(pending[0].options.signal.aborted,true);
const second=preview.previewAmazonLink();
pending[0].resolve({draft:{item_name:'obsolete'}});
await first;
assert.equal(fields.siteInventoryAmazonPreviewButton.disabled,true);
assert.deepEqual(applied,[]);
pending[1].resolve({draft:{item_name:'current'}});
await second;
assert.deepEqual(applied,['current']);
const changed=preview.previewAmazonLink();
fields.siteInventoryAmazonImportType.value='tool';
pending[2].resolve({draft:{item_name:'wrong type'}});
await changed;
assert.deepEqual(applied,['current']);
const failed=preview.previewAmazonLink();
pending[3].reject(new Error('Temporary failure'));
await failed;
assert.match(messages.at(-1),/Temporary failure/);
assert.equal(fields.siteInventoryAmazonPreviewButton.disabled,false);
console.log('P0 #1135 fragmented stream, duplicate submission and stale preview checks PASS');
