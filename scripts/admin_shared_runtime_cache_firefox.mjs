import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import vm from 'node:vm';
import {firefox,chromium} from 'playwright';

const root=resolve('.');
const middleware=readFileSync(resolve(root,'functions/_middleware.js'),'utf8');
const worker=readFileSync(resolve(root,'sw.js'),'utf8');
const cacheName='devilndove-shell-r450';
const probe='/public/js/admin-cache-probe.js?v=old';
const generic='/js/admin-referrer-probe.js';
const noStore='/public/js/cache-no-store-probe.js';
const counters=new Map();

// Exercise the exact nonce/asset rewrite handler in source without emulating
// the production authorization pipeline. A real Worker preview remains required.
const nonceHandler=middleware.slice(middleware.indexOf('function withScriptNonceCsp('),middleware.indexOf('async function finish('));
const handlers={};
class Rewriter {
 on(selector,handler){handlers[selector]=handler;return this;}
 transform(response){return response;}
}
const ctx={HTMLRewriter:Rewriter,randomCspNonce:()=> 'fixture-nonce',cspForNonce:()=>'',cspReportOnlyForNonce:()=>'',isAdminRuntimePath:p=>p.startsWith('/admin/'),URL,Headers,Response};
vm.runInNewContext(nonceHandler+';withScriptNonceCsp(new Response("fixture",{headers:{"content-type":"text/html"}}),{method:"GET",url:"https://fixture.invalid/admin/inventory-operations/"});',ctx);
for(const src of ['/public/js/admin-site-item-inventory-multistation.js?v=470','/public/js/site-auth-ui.js?v=179','/js/main.js?v=462','/public/js/admin-release-gate-status-431.js']){
 const attrs={src};handlers.script.element({getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v});
 assert.equal(attrs.nonce,'fixture-nonce');
 const u=new URL(attrs.src,'https://fixture.invalid');
 assert.equal(u.searchParams.get('ddrev'),'261201');
 assert.equal(u.searchParams.get('v'),new URL(src,'https://fixture.invalid').searchParams.get('v'));
}
const external={src:'https://cdn.invalid/other.js'};
handlers.script.element({getAttribute:k=>external[k],setAttribute:(k,v)=>external[k]=v});
assert.equal(external.src,'https://cdn.invalid/other.js');
const inline={};
handlers.script.element({getAttribute:k=>inline[k]??null,setAttribute:(k,v)=>inline[k]=v});
assert.equal(inline.src,undefined);
console.log('Actual middleware nonce and same-origin script revision handler PASS');

const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const html='<html><head><title>Isolated service-worker fixture</title></head><body>Fixture only</body></html>';
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 const p=u.pathname;
 counters.set(p,(counters.get(p)||0)+1);
 const send=(body,contentType='text/html',headers={})=>{res.writeHead(200,{'Content-Type':contentType,...headers});res.end(body);};
 if(p==='/sw.js')return send(worker,'text/javascript',{'Cache-Control':'no-store'});
 if(p===new URL(probe,'http://localhost').pathname||p===generic||p===noStore)
  return send('fresh network fixture '+p,'text/javascript',{'Cache-Control':'no-store'});
 if(p==='/admin/cache-probe/'||p==='/cache-probe/')return send(html,'text/html',{'Cache-Control':'no-store'});
 const local=resolve(root,'.'+p);
 if(local.startsWith(root+'/')&&existsSync(local)&&statSync(local).isFile())return send(readFileSync(local),type[extname(local)]||'application/octet-stream');
 // Precache dependencies are intentionally harmless local fixture responses.
 return send(html);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
try{
 for(const engine of [firefox,chromium]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage();
   page.setDefaultTimeout(12000);
   await page.goto(origin+'/admin/cache-probe/');
   await page.evaluate(async({cacheName,probe})=>{
    const cache=await caches.open(cacheName);
    await cache.put(probe,new Response('obsolete Admin script'));
    await navigator.serviceWorker.register('/sw.js',{scope:'/'});
    await navigator.serviceWorker.ready;
   },{cacheName,probe});
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
   const purged=await page.evaluate(async({cacheName,probe})=>!(await (await caches.open(cacheName)).match(probe)),{cacheName,probe});
   assert.ok(purged,'activation did not remove stale Admin script');
   // Even if old entries are inserted after activation, Admin must bypass them.
   const observed=await page.evaluate(async({cacheName,probe,generic,noStore})=>{
    const cache=await caches.open(cacheName);
    await cache.put(probe,new Response('stale cached Admin script'));
    await cache.put(generic,new Response('stale generic asset'));
    const a=await (await fetch(probe)).text();
    const b=await (await fetch(generic)).text();
    const c=await (await fetch(noStore)).text();
    return {a,b,c,noStoreCached:!!(await cache.match(noStore))};
   },{cacheName,probe,generic,noStore});
   assert.match(observed.a,/^fresh network fixture/);
   assert.match(observed.b,/^fresh network fixture/);
   assert.match(observed.c,/^fresh network fixture/);
   assert.equal(observed.noStoreCached,false);
   // A public page may still cache ordinary public assets, but not no-store responses.
   await page.goto(origin+'/cache-probe/');
   const publicRead=await page.evaluate(async({cacheName,noStore})=>{
    await fetch(noStore);
    await new Promise(r=>setTimeout(r,150));
    return !!(await (await caches.open(cacheName)).match(noStore));
   },{cacheName,noStore});
   assert.equal(publicRead,false);
   assert.ok((counters.get(new URL(probe,origin).pathname)||0)>0);
   console.log(engine.name(),'actual Service Worker: stale Admin purge, network bypass, referrer bypass and no-store non-caching PASS');
  }finally{await browser.close();}
 }
}finally{await new Promise(resolve=>server.close(resolve));}
