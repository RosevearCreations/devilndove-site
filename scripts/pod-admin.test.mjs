import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/admin/workshop-capacity.js';
const origin='https://test.invalid';
const selection={blueprint:5,provider:8,selected:[91,93]};
async function call({role='admin',method='POST',data=selection,source=origin,enabled='true',auth=true,config={}}={}){
 const body=method==='POST'?JSON.stringify(data):undefined;
 const headers={'Content-Type':'application/json',Origin:source,'Content-Length':String(body?.length||0)};
 if(auth)headers.Cookie='dd_auth_token=fixture';
 const DB={prepare:()=>({bind:()=>({first:async()=>({user_id:1,is_active:1,role})})})};
 const env={DB,PRINTIFY_READ_ENABLED:enabled,PRINTIFY_API_TOKEN:'test-only',PRINTIFY_SHOP_ID:'41',...config};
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
  assert.equal(init.redirect,'manual');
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

test('name discovery only discloses the verified ID and checks it again for catalogue selection',async t=>{
 const config={PRINTIFY_SHOP_ID:undefined,PRINTIFY_SHOP_NAME:'Devil n Dove'};
 const match={id:117,title:' DEVIL n  Dove ',sales_channel:'custom_integration'};
 const data={action:'discover'};
 let rows=[match,{...match,id:119,title:'Another shop'}];
 const remote=t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('shops.json')?rows:{variants:[]}));
 assert.deepEqual(await call({data,config}),[200,{shopId:117,channel:'custom_integration',dispatchAllowed:false}]);
 assert.equal(remote.mock.callCount(),1);
 assert.equal((await call({config}))[1].snapshot.shopId,117);
 assert.equal(remote.mock.callCount(),3);
 for(const [patch,code] of [[[],'SHOP_MISMATCH'],[[match,{...match,id:2}],'DUPLICATE_NAME'],
  [[{...match,id:null}],'SHOP_MISMATCH'],[[{...match,title:'Devil n Dove 2'}],'SHOP_MISMATCH'],
  [[{...match,sales_channel:'disconnected'}],'WRONG_CHANNEL']]){
  rows=patch;
  assert.equal((await call({config,data}))[1].error,code);
 }
 rows=[match];
 for(const pin of ['41','117x','0'])assert.equal((await call({config:{...config,PRINTIFY_SHOP_ID:pin},data}))[0],502);
 assert.equal((await call({config:{...config,PRINTIFY_SHOP_ID:'117'},data}))[1].shopId,117);
 const count=remote.mock.callCount();
 for(const opts of [{auth:false},{role:'customer'},{enabled:'false'},{source:'https://other.invalid'},
    {data:{action:'discover',title:'Another shop'}}])assert.ok((await call({config,data,...opts}))[0]>=400);
 assert.equal(remote.mock.callCount(),count);
 remote.mock.mockImplementation(async()=>new Response(null,{status:403}));
 assert.equal((await call({config,data}))[1].error,'ACCESS_DENIED');
});
