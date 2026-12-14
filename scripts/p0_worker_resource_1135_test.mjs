import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/admin/amazon-link-preview.js';
import {readFileSync} from 'node:fs';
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
} finally {globalThis.fetch=originalFetch;}
console.log('P0 #1135 bounded preview, redirect denial, authorization, cancellation and streaming source checks PASS');
