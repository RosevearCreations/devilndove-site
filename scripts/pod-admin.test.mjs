import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/admin/workshop-capacity.js';
const origin='https://test.invalid';
const selection={blueprint:5,provider:8,selected:[91,93]};
async function call({role='admin',method='POST',data=selection,source=origin,enabled='true',auth=true}={}){
 const body=method==='POST'?JSON.stringify(data):undefined;
 const headers={'Content-Type':'application/json',Origin:source,'Content-Length':String(body?.length||0)};
 if(auth)headers.Cookie='dd_auth_token=fixture';
 const DB={prepare:()=>({bind:()=>({first:async()=>({user_id:1,is_active:1,role})})})};
 const env={DB,PRINTIFY_READ_ENABLED:enabled,PRINTIFY_API_TOKEN:'test-only',PRINTIFY_SHOP_ID:'41'};
 const response=await onRequest({env,request:new Request(origin+'/api/admin/workshop-capacity',{method,body,headers})});
 assert.match(response.headers.get('cache-control'),/no-store/);
 const json=await response.json();
 assert.equal(json.dispatchAllowed,false);
 assert.ok(!JSON.stringify(json).includes('test-only'));
 return [response.status,json];
}
test('access, configuration and shape guards precede any supplier traffic',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error()});
 for(const [opts,status] of [[{auth:false},403],[{role:'customer'},403],[{method:'PUT'},405],
  [{enabled:'false'},409],[{source:'https://other.invalid'},403],[{data:{...selection,extra:1}},400],
  [{data:{...selection,selected:[1,1]}},400],[{data:{...selection,selected:Array(51).fill(1)}},400]])
  assert.equal((await call(opts))[0],status);
 assert.deepEqual(await call({method:'GET'}),[200,{shopPresent:true,tokenPresent:true,enabled:true,dispatchAllowed:false}]);
 assert.equal(fetch.mock.callCount(),0);
});
test('verify custom shop before reading selected variants and discard other titles',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(init.method,'GET');
  assert.equal(init.redirect,'error');
  return Response.json(url.endsWith('/shops.json')?[{id:41,sales_channel:'custom_integration'}]:
    {variants:[{id:91,title:'White mug'},{id:92,title:'Unselected'}]});
 });
 const [status,data]=await call();
 assert.equal(status,200);
 assert.equal(fetch.mock.callCount(),2);
 assert.deepEqual(data.snapshot.selected,[91,93]);
 assert.deepEqual(data.snapshot.variants.map(v=>v.variantId),[91]);
 assert.equal(data.snapshot.variants[0].approved,false);
});
test('wrong shop or throttling prevents the second request',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json([{id:42}]));
 assert.equal((await call())[1].error,'SHOP_MISMATCH');
 fetch.mock.mockImplementation(async()=>new Response(null,{status:429}));
 assert.equal((await call())[1].error,'RATE_LIMITED');
 assert.equal(fetch.mock.callCount(),2);
});
