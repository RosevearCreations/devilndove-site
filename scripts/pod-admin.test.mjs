import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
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

function storage(){
 const rows=new Map();
 const db={rows,fail:'',prepare(sql){return {bind(...args){
  return {first:async()=>sql.includes('sessions')?{user_id:7,is_active:1,role:'admin'}:rows.get(args[0]),
   all:async()=>{
    assert.match(sql,/setting_key IN /);
    assert.equal(new Set(args).size,12);
    return {results:[...rows].filter(([k,v])=>args.includes(k)&&!v.is_public).map(([setting_key,v])=>({setting_key,...v}))};
   },
   run:async()=>{
    const update=sql.startsWith('UPDATE');
    const [key,value]=update?[args[2],args[0]]:args;
    if(db.fail&&key.endsWith(db.fail))throw Error('fixture');
    if(update?rows.get(key)?.setting_value!==args[3]:rows.has(key))return {meta:{changes:0}};
    rows.set(key,{setting_value:value,is_public:0});return {meta:{changes:1}};
   }};
 }}}};
 return db;
}
const sample=type=>({type,colour:'Navy',size:'M',area:'Front',x:5,y:2,mockup:'TEST-1',cost:1200,price:2500,route:'workshop',variant:''});
const batch={action:'create',design:'test-maple',revision:'r1',items:['shirt','sweatshirt','canvas'].map(sample)};
test('private studio review, partial retry, immutable revisions and opt-outs without provider access',async t=>{
 const DB=storage(),remote=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected')});
 const send=async data=>(await call({data,enabled:'false',config:{DB}}))[1];
 const statuses=async data=>(await send(data)).results.map(x=>x.status);
 assert.deepEqual(await statuses({...batch,action:'review'}),['READY','READY','READY']);
 assert.equal(DB.rows.size,0);
 DB.fail='.canvas';
 assert.deepEqual(await statuses(batch),['CREATED','CREATED','RETRY']);
 DB.fail='';
 assert.deepEqual(await statuses(batch),['EXISTS','EXISTS','CREATED']);
 assert.deepEqual(await statuses({...batch,items:[{...sample('shirt'),price:999}]}),['CONFLICT']);
 const lookup={design:batch.design,revision:'r1',action:'load'};
 const {drafts}=await send(lookup);
 assert.equal(drafts.length,3);
 assert.ok(drafts.every(d=>!d.published&&!d.dispatchAllowed&&d.options.type!=='mug'));
 await send({...batch,revision:'r2',items:drafts.filter(d=>d.options.type!=='shirt').map(d=>d.options)});
 assert.equal((await send({...lookup,revision:'r2'})).drafts.length,2);
 assert.deepEqual((await send(lookup)).drafts,drafts);
 assert.equal(remote.mock.callCount(),0);
});
test('studio rejects unauthorized actions, extra fields, duplicate types and namespace escapes',async()=>{
 for(const options of [{auth:false},{role:'customer'},{source:'https://other.invalid'}])assert.equal((await call({data:batch,...options}))[0],403);
 for(const patch of [{design:'%'},{revision:'a_b'},{items:[]},{items:[sample('mug'),sample('mug')]},{publish:true}]){
  assert.equal((await call({data:{...batch,...patch}}))[0],400);
 }
 for(const patch of [{cost:-1},{image:'secret'},{area:'<tag>'},{x:3.2},{price:1.5},{route:'order'}]){
  assert.equal((await call({data:{...batch,items:[{...sample('shirt'),...patch}]}}))[1].results[0].status,'INVALID');
 }
});
test('variant sync isolates selected rows, keeps changes and blocks missing or stale choices',async t=>{
 const DB=storage();
 let variants=[{id:91,title:'Navy'},{id:92,title:'Unselected'}],now=Date.now();
 t.mock.method(Date,'now',()=>++now);
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(init.method,'GET');
  return Response.json(url.endsWith('shops.json')?[{id:41,sales_channel:'custom_integration'}]:{variants});
 });
 const send=async data=>(await call({data,config:{DB}}))[1];
 const sync=()=>send({...selection,action:'sync'});
 const {records}=await sync();
 assert.deepEqual(records.map(r=>r.row.status),['STAGED','MISSING']);
 assert.equal((await sync()).records[0].history.length,1);
 assert.equal(DB.rows.size,2);
 const draft={...batch,items:[{...sample('shirt'),route:'printify',variant:records[0].row.key}]};
 assert.equal((await send(draft)).results[0].status,'CREATED');
 now+=86400001;draft.revision='r2';
 assert.equal((await send(draft)).results[0].status,'CHECK_VARIANT');
 variants=[];
 assert.equal((await sync()).records[0].history.length,2);
 assert.equal((await send(draft)).results[0].status,'CHECK_VARIANT');
});

test('catalogue picker limits fields and binds Canadian estimates to exact selected IDs',async t=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 const profile={variant_ids:[91],countries:['CA'],first_item:{cost:650,currency:'USD'},additional_items:{cost:120,currency:'USD'}};
 let profiles=[profile];
 const remote=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(init.method,'GET');
  if(url.endsWith('/shops.json'))return Response.json([{id:41,sales_channel:'custom_integration'}]);
  if(url.endsWith('/shipping.json'))return Response.json({profiles});
  if(url.endsWith('/variants.json?show-out-of-stock=0'))return Response.json({variants:[{id:91,title:'White M'}]});
  return Response.json([{id:5,title:'Cotton',other:'discard'}]);
 });
 for(const patch of [{},{blueprint:5}])assert.deepEqual((await send({action:'catalogue',...patch})).choices,[{id:5,title:'Cotton'}]);
 assert.deepEqual((await send({action:'catalogue',blueprint:5,provider:8})).choices,[{id:91,title:'White M'}]);
 assert.equal(DB.rows.size,0);
 const count=remote.mock.callCount();
 for(const patch of [{provider:8},{blueprint:'../'},{url:'example'}])assert.equal((await send({action:'catalogue',...patch})).error,'SELECTION');
 assert.equal(remote.mock.callCount(),count);
 const sync=async()=> (await send({...selection,action:'sync'})).records;
 const first=await sync();
 assert.deepEqual(first[0].shipping,{country:'CA',currency:'USD',first:650,additional:120});
 assert.equal(first[1].shipping,null);
 profiles=[profile,profile];
 const next=await sync();
 assert.equal(next[0].shipping,null);
 assert.equal(next[0].row.revision,2);
});


test('load reads only private exact product keys and refuses mismatched records',async()=>{
 const DB=storage(),send=async data=>call({data,config:{DB}});
 await send(batch);
 const [key,record]=[...DB.rows][0];
 DB.rows.set(key+'.bad',{setting_value:'not a draft',is_public:0});
 const lookup={action:'load',design:batch.design,revision:'r1'};
 assert.equal((await send(lookup))[1].drafts.length,3);
 record.is_public=1;
 assert.equal((await send(lookup))[1].drafts.length,2);
 record.is_public=0;
 record.setting_value=JSON.stringify({...JSON.parse(record.setting_value),revision:'r2'});
 assert.equal((await send(lookup))[0],503);
});

const inspect={action:'inspect',design:batch.design,revision:'r1',type:'shirt'};
const plan={width:100,height:80,templateW:105,templateH:82,image:'a'.repeat(64),qty:2,available:true,capacity:2,
 shipping:600,shippingPaid:500,tax:715,packaging:100,handling:100,feeBps:290,fixed:30,funds:0,margin:3000,minimum:1500};
const proof={...inspect,action:'proof',plan};
test('bind private receipt to saved offsets and prices, preserve first review and exclude tax',async t=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 t.mock.method(globalThis,'fetch',()=>{throw Error('no outside access')});
 assert.equal((await send(proof)).error,'DRAFT_REQUIRED');
 await send(batch);
 for(const change of [{width:101},{height:81},{templateH:81}])
  assert.equal((await send({...proof,plan:{...plan,...change}})).error,'PRINT_BOUNDS');
 const preview=await send({...proof,action:'estimate'});
 assert.equal(preview.preview,true);
 assert.equal(preview.receipt.profit,2089);
 assert.equal(DB.rows.size,3);
 const {receipt:r}=await send(proof);
 assert.deepEqual([r.revenue,r.due,r.fees,r.total,r.profit,r.status],[5500,3000,211,3411,2089,'REVIEW_ONLY']);
 assert.equal(r.dispatchAllowed,false);
 assert.equal((await send(proof)).duplicate,true);
 assert.equal((await send({...proof,plan:{...plan,image:'b'.repeat(64)}})).error,'REVISION_CONFLICT');
 assert.deepEqual((await send(inspect)).receipt,r);
 assert.equal((await send({...inspect,type:'canvas'})).receipt,null);
 assert.equal(DB.rows.size,4);
});
test('reject extra data, non-admin, foreign origins, oversized and fractional proofs',async()=>{
 const DB=storage();
 await call({data:batch,config:{DB}});
 for(const patch of [{url:'private'},{qty:0},{width:20001},{width:6000,height:6000},{image:'data:any'},{tax:-1},{fixed:1.2},{margin:10001},{price:100}]){
  assert.equal((await call({data:{...proof,plan:{...plan,...patch}},config:{DB}}))[0],400);
 }
 for(const opts of [{auth:false},{role:'customer'},{source:'https://other.invalid'}])
  assert.equal((await call({data:proof,...opts}))[0],403);
 assert.equal(DB.rows.size,3);
});
test('no automatic reroute when capacity, profitability or funding fails',async()=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 await send(batch);
 const {receipt}=await send({...proof,plan:{...plan,capacity:1,margin:4500}});
 assert.equal(receipt.status,'HOLD');assert.equal(receipt.holds.length,2);assert.equal(receipt.route,'workshop');
 const variant='printify/41/5/8/91';
 const row={key:variant,revision:1,observedAt:Date.now(),status:'STAGED'};
 const entry={is_public:0,setting_value:JSON.stringify({row})};
 DB.rows.set('site.admin.printing.v1.catalogue.'+variant,entry);
 await send({...batch,revision:'r2',items:[{...sample('shirt'),route:'printify',variant}]});
 row.revision++;entry.setting_value=JSON.stringify({row});
 const print=(await send({...proof,revision:'r2'})).receipt;
 assert.equal(print.gap,3000);assert.equal(print.status,'HOLD');
 assert.ok(print.holds.some(x=>x.includes('expired')));assert.equal(print.dispatchAllowed,false);
});

test('manufacturing list isolates private keys and pages by design without exposing proof hashes',async()=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 await send(batch);await send(proof);
 for(let i=0;i<5;i++)await send({...batch,revision:'r'+(i+2)});
 await send({...batch,design:'another'});
 DB.rows.get('site.admin.printing.v1.draft.test-maple.r1.canvas').is_public=1;
 const prepare=DB.prepare;
 DB.prepare=sql=>!sql.includes('LEFT JOIN')?prepare(sql):{bind:(receipts,offset,start,end)=>({all:async()=>{
  assert.match(sql,/d.is_public=0/);assert.match(sql,/p.is_public=0/);assert.match(sql,/LIMIT 13/);
  return {results:[...DB.rows.keys()].sort().filter(k=>k>start&&k<end&&!DB.rows.get(k).is_public).slice(0,13)
    .map(k=>({setting_key:k,setting_value:DB.rows.get(k).setting_value,receipt:DB.rows.get(receipts+k.slice(offset-1))?.setting_value}))};
 }})};
 const query={action:'queue',filter:'test-map',after:''};
 const a=await send(query),b=await send({...query,after:a.next});
 assert.equal(a.records.length,12);assert.equal(b.records.length,5);assert.equal(b.next,'');
 assert.equal(new Set([...a.records,...b.records].map(r=>r.revision+r.type)).size,17);
 assert.equal(a.records.find(x=>x.status==='REVIEW_ONLY').profit,2089);
 assert.ok(!JSON.stringify(a).includes(plan.image));
 assert.ok(!JSON.stringify(a).includes('actor'));
 for(const patch of [{filter:'%'},{filter:'a',after:a.next},{after:'..'},{raw:true}])
  assert.equal((await send({...query,...patch})).error,'QUEUE_FILTER');
 assert.equal((await call({data:query,role:'customer'}))[0],403);
});

test('shared product pauses, conflicting edits, stale review and recovery never authorize transfer',async()=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 const get={action:'capacity',type:'shirt'};
 const pause={...get,units:1,available:false,version:0};
 await send(batch);
 assert.equal((await send(get)).policy,null);
 assert.equal((await send(pause)).policy.version,1);
 assert.equal((await send({...pause,units:100})).error,'CAPACITY_CHANGED');
 assert.equal((await send({...pause,units:-1,version:1})).error,'CAPACITY_INPUT');
 const estimate=await send({...proof,action:'estimate'});
 assert.equal(estimate.receipt.status,'HOLD');
 assert.equal(estimate.receipt.capacityRevision,1);
 assert.equal(estimate.receipt.holds.length,2);
 assert.equal((await send({...proof,version:0})).error,'CAPACITY_CHANGED');
 assert.equal((await send({...proof,version:1})).receipt.status,'HOLD');
 assert.equal((await send({...pause,available:true,units:5,version:1})).policy.version,2);
 const old=await send(inspect);
 assert.equal(old.receipt.status,'HOLD');
 assert.ok(old.holds.some(h=>h.includes('changed')));
 assert.equal((await send(get)).history.length,2);
 assert.equal((await send({...get,type:'canvas'})).policy,null);
 await send({...batch,revision:'r2'});
 const current=(await send({...proof,revision:'r2',version:2})).receipt;
 assert.equal(current.status,'REVIEW_ONLY');
 assert.equal(current.dispatchAllowed,false);
 for(const opts of [{auth:false},{role:'customer'},{source:'https://other.invalid'}])
  assert.equal((await call({data:pause,...opts}))[0],403);
});

test('native check reconciles credits, balances, payment, status history and privacy without writes',async()=>{
 const order={order_id:7,order_status:'preparing',latest_history_status:'preparing',payment_status:'paid',currency:'CAD',
  subtotal_cents:8500,shipping_cents:1500,tax_cents:1300,discount_cents:2000,total_cents:9300,customer_name:'NEVER_RETURN'};
 const items=[{order_item_id:1,product_id:16,quantity:2,unit_price_cents:4250,line_subtotal_cents:8500}];
 const DB={prepare(sql){
  assert.match(sql.trim(),/^SELECT/i);
  return {bind:()=>({first:()=>sql.includes('sessions')?{user_id:7,is_active:1,role:'admin'}:order,all:()=>({results:items})})};
 }};
 const data={action:'orderCheck',orderId:7};
 const run=async()=> (await call({data,config:{DB}}))[1];
 const good=await run();
 assert.equal(good.amount,9300);assert.deepEqual(good.holds,[]);
 assert.equal(good.routingApproved,false);assert.ok(!JSON.stringify(good).includes('NEVER_RETURN'));
 items[0].line_subtotal_cents++;order.payment_status='partially_refunded';order.latest_history_status='cancelled';
 assert.equal((await run()).holds.length,3);
 order.total_cents++;order.order_status='returned';items[0].line_subtotal_cents--;
 assert.ok((await run()).holds.some(h=>h.includes('balance')));
 assert.equal((await call({data:{...data,orderId:0},config:{DB}}))[0],400);
 assert.equal((await call({data,role:'customer'}))[0],403);
});

const identity={action:'mapping',design:batch.design,revision:'r1',type:'shirt'};
const link={...identity,mode:'record',product:42,sku:'NAVY-M',original:'b'.repeat(64),print:plan.image};
const freeze={...identity,mode:'freeze',orderId:7,line:1};
function mappedDb(){
 const DB=storage(),prepare=DB.prepare;
 DB.order={order_id:7,order_status:'paid',latest_history_status:'paid',payment_status:'paid',currency:'CAD',
  subtotal_cents:5000,shipping_cents:500,tax_cents:715,discount_cents:0,total_cents:6215};
 DB.item={order_item_id:1,product_id:42,quantity:2,unit_price_cents:2500,line_subtotal_cents:5000,sku:'NAVY-M'};
 DB.product={product_id:42,price_cents:2500,sku:'NAVY-M'};
 DB.prepare=sql=>{
  if(sql.startsWith('INSERT INTO app_settings')&&sql.includes('FROM orders o'))return {bind:(key,value)=>({run:()=>{
   if(DB.rows.has(key)||DB.race)return {meta:{changes:0}};
   DB.rows.set(key,{setting_value:value,is_public:0});return {meta:{changes:1}};
  }})};
  if(sql.includes('FROM products'))return {bind:()=>({first:()=>DB.product})};
  if(sql.includes('FROM orders o'))return {bind:()=>({first:()=>DB.order})};
  if(sql.includes('FROM order_items'))return {bind:()=>({first:()=>DB.item,all:()=>({results:[DB.item]})})};
  return prepare(sql);
 };
 return {DB,send:async data=>(await call({data,config:{DB}}))[1]};
}
test('private product match requires a reviewed file, exact SKU and price, no raw uploads',async()=>{
 const {DB,send}=mappedDb();
 await send(batch);
 assert.equal((await send(link)).error,'PROOF_REQUIRED');
 await send(proof);
 assert.equal((await send({...link,print:'c'.repeat(64)})).error,'WRONG_FILE');
 for(const patch of [{sku:'navy-m'},{product:43}])assert.equal((await send({...link,...patch})).error,'PRODUCT_CHANGED');
 for(const patch of [{image:'file'},{original:'abc'},{type:'unknown'},{product:0}])assert.equal((await send({...link,...patch})).error,'INPUT');
 assert.equal((await send({...link,mode:'match'})).recorded,false);
 assert.equal((await send({...identity,mode:'inspect'})).match,null);
 assert.equal((await send(link)).recorded,true);
 assert.equal((await send({...link,original:'c'.repeat(64)})).error,'MATCH_CONFLICT');
 DB.product.price_cents++;
 assert.equal((await send(freeze)).error,'PRODUCT_CHANGED');
 for(const opts of [{role:'customer'},{auth:false},{source:'https://other.invalid'}])
  assert.equal((await call({data:link,...opts}))[0],403);
});
test('paid exact line freezes once, rejects reassignment and reports later refund',async()=>{
 const {DB,send}=mappedDb();
 await send(batch);await send(proof);await send(link);
 assert.equal((await send({...freeze,mode:'check'})).frozen,false);
 DB.race=true;
 assert.equal((await send(freeze)).error,'RECHECK');
 DB.race=false;
 const a=await send(freeze);assert.equal(a.frozen,true);assert.equal(a.routingApproved,false);
 const size=DB.rows.size;
 assert.equal((await send(freeze)).frozen,true);assert.equal(DB.rows.size,size);
 for(const x of [batch,proof,link])await send({...x,revision:'r2'});
 assert.equal((await send({...freeze,revision:'r2'})).error,'LINE_CONFLICT');
 DB.order.payment_status='refunded';
 assert.ok((await send(freeze)).holds.length>0);
});
test('stale evidence, changed capacity, wrong line and incomplete payment stay blocked',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const {DB,send}=mappedDb();
 await send(batch);await send(proof);await send(link);
 assert.equal((await send({...freeze,line:99})).error,'LINE_CHANGED');
 DB.item.sku='OTHER';assert.equal((await send(freeze)).error,'LINE_CHANGED');DB.item.sku='NAVY-M';
 DB.order.payment_status='pending';assert.equal((await send(freeze)).error,'REVIEW_HOLD');
 DB.order.payment_status='paid';now+=86400000;
 assert.equal((await send(freeze)).error,'REVIEW_HOLD');now-=86400000;
 await send({action:'capacity',type:'shirt',version:0,units:10,available:true});
 assert.equal((await send(freeze)).error,'REVIEW_HOLD');
});

const track={action:'tracking',orderId:7,line:1};
const observation=(version,state,parcel='boxA',tracking='')=>({...track,version,event:{id:'e'+version,state,parcel,qty:1,tracking}});
test('durable private parcel log splits quantities, rejects replay conflicts and handles returns',async()=>{
 const {send,DB}=mappedDb();
 assert.equal((await send(track)).error,'NO_SNAPSHOT');
 for(const x of [batch,proof,link,freeze])await send(x);
 assert.equal((await send(track)).remaining,2);
 const planned=observation(0,'planned');
 assert.equal((await send(planned)).remaining,1);
 assert.equal((await send(planned)).duplicate,true);
 assert.equal((await send(observation(0,'planned','boxB'))).error,'EVENT_CONFLICT');
 assert.equal((await send(observation(1,'planned','boxB'))).remaining,0);
 assert.equal((await send(observation(2,'planned','boxC'))).error,'QUANTITY');
 assert.equal((await send(observation(2,'delivered'))).error,'SEQUENCE');
 assert.equal((await send(observation(2,'uncertain'))).exceptions,1);
 assert.equal((await send(observation(3,'shipped','boxA','TEST01'))).exceptions,0);
 assert.equal((await send(observation(4,'shipped','boxB','TEST01'))).error,'TRACKING_CONFLICT');
 assert.equal((await send(observation(4,'delivered'))).delivered,1);
 DB.order.payment_status='refunded';
 assert.equal((await send(observation(5,'shipped','boxB','TEST02'))).error,'ORDER_REVIEW');
 const r=await send(observation(5,'returned'));
 assert.equal(r.returned,1);assert.equal(r.delivered,0);assert.equal(r.version,6);
 assert.ok(!JSON.stringify(r).includes('actor'));assert.equal(r.routingApproved,false);
 assert.equal((await send(track)).version,6);
});
test('tracking refuses stale versions, extra fields, unauthorized writes and changes in quantity',async()=>{
 const {send}=mappedDb();for(const x of [batch,proof,link,freeze])await send(x);
 const x=observation(0,'planned');await send(x);
 assert.equal((await send({...observation(1,'failed'),version:0})).error,'RELOAD');
 const y=observation(1,'cancelled');
 for(const patch of [{qty:0},{id:'a b'},{notes:'private'},{tracking:'unwanted'}])
  assert.equal((await send({...y,event:{...y.event,...patch}})).error,'INPUT');
 assert.equal((await send({...y,event:{...y.event,qty:2}})).error,'QUANTITY');
 for(const opts of [{auth:false},{role:'customer'},{source:'https://other.invalid'}])
  assert.equal((await call({data:y,...opts}))[0],403);
 assert.equal((await send(y)).remaining,2);
 assert.equal((await send(observation(2,'planned','replacement'))).remaining,1);
 assert.equal((await send(observation(3,'failed','replacement'))).exceptions,1);
});

test('private print archive validates bytes, independent review and hold history',async()=>{
 const DB=storage(),objects=new Map();
 const bucket={head:async key=>objects.get(key),get:async key=>objects.get(key),async put(key,body,options){
  assert.match(key,/^private-print\/v1\//);
  assert.equal(options.onlyIf.get('If-None-Match'),'*');
  assert.ok(!objects.has(key));
  const bytes=await new Response(body).arrayBuffer(),sha256=await crypto.subtle.digest('SHA-256',bytes);
  if(Buffer.from(sha256).toString('hex')!==options.sha256)throw Error('checksum');
  const obj={checksums:{sha256},size:bytes.byteLength,customMetadata:options.customMetadata,body:bytes};
  objects.set(key,obj);return obj;
 }};
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sample'))).toString('hex');
 const match={design:'test',revision:'r1',type:'shirt',dispatchAllowed:false,actor:6,original:digest,print:digest};
 const key='site.admin.printing.v1.match.test.r1.shirt';
 const headers={'Content-Type':'application/octet-stream',Origin:origin,Cookie:'dd_auth_token=test',
  'X-Print-Design':'test','X-Print-Revision':'r1','X-Print-Type':'shirt'};
 async function invoke(mode,extra={},body){
  const request=new Request(origin+'/api/admin/workshop-capacity',{method:'POST',headers:{...headers,'X-Print-Mode':mode,'Content-Length':String(body?.length||0),...extra},body});
  const res=await onRequest({request,env:{DB,CAIP_PRIVATE_MEDIA_BUCKET:bucket}});
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  if(mode==='download'&&res.ok){assert.match(res.headers.get('Content-Disposition'),/attachment/);return res.text()}
  const result=await res.json();assert.equal(result.dispatchAllowed,false);
  assert(!JSON.stringify(result).includes(digest));return result;
 }
 assert.equal((await invoke('status',{Origin:'https://other.invalid'})).error,'ORIGIN_OR_FORMAT');
 assert.equal((await invoke('status',{Cookie:''})).error,'ADMIN_REQUIRED');
 assert.equal((await invoke('status')).error,'MATCH_REQUIRED');
 DB.rows.set(key,{setting_value:JSON.stringify(match),is_public:0});
 const file={'X-Print-File':'original','X-Print-Digest':digest};
 assert.equal((await invoke('store',{...file,'X-Print-Digest':'invalid'},'sample')).error,'WRONG_FILE');
 assert.equal((await invoke('store',file,'tamper')).error,'ARCHIVE_FAILED');
 assert.equal(objects.size,0);
 for(const part of ['original','print','print'])await invoke('store',{...file,'X-Print-File':part},'sample');
 assert.equal(objects.size,2);
 assert.equal(await invoke('download',file),'sample');
 const review={'X-Print-Original':digest,'X-Print-Print':digest,'X-Print-Version':'0'};
 assert.equal((await invoke('approve',review)).error,'INDEPENDENT_CHECK');
 for(const obj of objects.values())obj.customMetadata.operator='6';
 assert.equal((await invoke('approve',{...review,'X-Print-Print':'wrong'})).error,'INDEPENDENT_CHECK');
 assert.equal((await invoke('approve',review)).rights,'approve');
 assert.equal((await invoke('hold',review)).error,'RECHECK');
 assert.equal((await invoke('hold',{'X-Print-Version':'1'})).rights,'hold');
 assert.equal((await invoke('status')).history.length,2);
 objects.values().next().value.checksums.sha256=new ArrayBuffer(32);
 assert.equal((await invoke('download',file)).error,'INTEGRITY');
 assert.equal((await invoke('status')).rights,'incomplete');
});
test('rights holds block snapshots and forward tracking even after a freeze',async()=>{
 const {DB,send}=mappedDb();
 for(const x of [batch,proof,link])await send(x);
 const key='site.admin.printing.v1.rights.'+[link.design,link.revision,link.type].join('.');
 const decision=mode=>DB.rows.set(key,{setting_value:JSON.stringify({history:[{mode}]}),is_public:0});
 decision('hold');assert.equal((await send(freeze)).error,'REVIEW_HOLD');
 decision('approve');assert.equal((await send(freeze)).frozen,true);
 decision('hold');assert.equal((await send(observation(0,'planned'))).error,'ORDER_REVIEW');
});

test('review flag pauses forward tracking, redacts staff and tracking IDs and never issues funds',async()=>{
 const {DB,send}=mappedDb();
 const open={action:'caseReview',orderId:7,line:1,step:'open',version:0,reason:'damage'};
 const page={action:'cases',orderId:null,after:''};
 assert.equal((await send(open)).error,'NO_SNAPSHOT');
 for(const x of [batch,proof,link,freeze,observation(0,'planned'),observation(1,'shipped','boxA','PRIVATE01')])await send(x);
 const prepare=DB.prepare;
 DB.prepare=sql=>sql.startsWith('SELECT setting_key FROM')?{bind:()=>({all:()=>({results:[{setting_key:'site.admin.printing.v1.line.7.1'}]})})}:prepare(sql);
 for(const patch of [{amount:100},{step:'refund'},{reason:'free text'}])assert.equal((await send({...open,...patch})).error,'INPUT');
 assert.equal((await send(open)).refundIssued,false);
 assert.equal((await send(open)).error,'RELOAD');
 assert.equal((await send(observation(2,'planned','boxB'))).error,'ORDER_REVIEW');
 assert.equal((await send(observation(2,'returned'))).returned,1);
 const refer={...open,version:1,step:'refer',reason:''};
 assert.equal((await send(refer)).version,2);
 assert.equal((await send({...refer,version:2})).error,'SEQUENCE');
 const report=await send(page);
 assert.equal(report.records[0].caseHistory.at(-1).step,'refer');
 assert.doesNotMatch(JSON.stringify(report),/PRIVATE01|actor|boxA|sku|original|frozenBy/);
 assert.equal((await send({...refer,version:2,step:'close'})).refundIssued,false);
 assert.equal((await send(observation(3,'planned','boxB'))).remaining,0);
 assert.equal(DB.order.payment_status,'paid');
 for(const patch of [{after:'%'},{orderId:9,after:'7.1'},{orderId:-1}])assert.equal((await send({...page,...patch})).error,'INPUT');
});

test('provider print-position evidence is staged by revision and blocks mismatched artwork template',async t=>{
 const DB=storage(),send=async data=>(await call({data,config:{DB}}))[1];
 let now=Date.now(),size=105;
 t.mock.method(Date,'now',()=>++now);
 t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('shops.json')?[{id:41,sales_channel:'custom_integration'}]:
  url.endsWith('shipping.json')?{profiles:[]}:{variants:[{id:91,title:'Navy',placeholders:[{position:'front_dtf',decoration_method:'dtf',width:size,height:82}]}]}));
 const sync=async()=> (await send({...selection,action:'sync'})).records[0];
 const first=await sync(),area={position:'front_dtf',decoration:'dtf',width:105,height:82};
 assert.deepEqual(first.areas,[area]);assert.equal((await sync()).row.revision,first.row.revision);
 const draft={...batch,items:[{...sample('shirt'),area:'front_dtf',route:'printify',variant:first.row.key}]};
 assert.equal((await send(draft)).results[0].status,'CREATED');
 assert.deepEqual((await send(inspect)).supplierArea,area);
 const mismatch=await send({...proof,action:'estimate',plan:{...plan,templateW:106}});
 assert.ok(mismatch.holds.includes('Template does not match supplier print dimensions'));
 assert.equal(mismatch.receipt.areaProof,null);
 const correct=await send(proof);
 assert.deepEqual(correct.receipt.areaProof,{...area,revision:first.row.revision});
 size=107;assert.equal((await sync()).row.revision,first.row.revision+1);
 const stale=await send(inspect);
 assert.ok(stale.holds.includes('Supplier print area evidence changed or was not recorded'));
});

test('failed parcels retain capacity until explicitly cancelled, then permit replacement without dispatch',async()=>{
 const {send,DB}=mappedDb();for(const x of [batch,proof,link,freeze])await send(x);
 assert.equal((await send(observation(0,'planned'))).remaining,1);
 assert.equal((await send(observation(1,'planned','boxB'))).remaining,0);
 assert.equal((await send(observation(2,'failed'))).exceptions,1);
 assert.equal((await send(observation(3,'planned','replacement'))).error,'QUANTITY');
 assert.equal((await send(observation(3,'shipped','boxA','TEST01'))).error,'SEQUENCE');
 const x=observation(3,'cancelled');
 const cancelled=await send(x);assert.equal(cancelled.remaining,1);assert.equal(cancelled.exceptions,0);
 assert.equal((await send(x)).duplicate,true);
 assert.equal((await send(observation(4,'cancelled'))).error,'SEQUENCE');
 const replacement=await send(observation(4,'planned','replacement'));
 assert.equal(replacement.remaining,0);assert.equal(replacement.routingApproved,false);
 assert.deepEqual(replacement.events.map(e=>e.state),['planned','planned','failed','cancelled','planned']);
 assert.equal((await send(observation(5,'shipped','boxA','TEST02'))).error,'SEQUENCE');
 DB.order.payment_status='refunded';
 assert.equal((await send(observation(5,'shipped','replacement','TEST03'))).error,'ORDER_REVIEW');
});


test('atomic freeze rejects changed or non-private proof, match, capacity and rights at insertion',async()=>{
 const {DB,send}=mappedDb();
 await send(batch);await send(proof);await send(link);
 const original=DB.prepare;
 const prefix='site.admin.printing.v1.';
 let mutate=()=>{};
 DB.prepare=sql=>{
  if(!sql.startsWith('INSERT INTO app_settings')||!sql.includes('FROM orders o'))return original(sql);
  return {bind:(...args)=>({run:()=>{
   const native=new DatabaseSync(':memory:');
   try{
    native.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value TEXT,is_public INTEGER,updated_by_user_id INTEGER,updated_at TEXT);
     CREATE TABLE orders(order_id INTEGER PRIMARY KEY,total_cents INTEGER,currency TEXT,payment_status TEXT,order_status TEXT);
     CREATE TABLE order_items(order_id INTEGER,order_item_id INTEGER,product_id INTEGER,sku TEXT,unit_price_cents INTEGER,quantity INTEGER);
     CREATE TABLE products(product_id INTEGER,sku TEXT,price_cents INTEGER);
     CREATE TABLE order_status_history(order_id INTEGER,new_status TEXT,created_at TEXT,history_id INTEGER);
     INSERT INTO orders VALUES(7,6215,'CAD','paid','paid');
     INSERT INTO order_items VALUES(7,1,42,'NAVY-M',2500,2);
     INSERT INTO products VALUES(42,'NAVY-M',2500);
     INSERT INTO order_status_history VALUES(7,'paid','2026-01-01',1);`);
    for(const [key,row] of DB.rows)native.prepare('INSERT INTO app_settings(setting_key,setting_value,is_public) VALUES(?,?,?)').run(key,row.setting_value,row.is_public);
    mutate(native);
    return {meta:native.prepare(sql).run(...args)};
   }finally{native.close()}
  }})};
 };
 for(const suffix of ['proof.test-maple.r1.shirt','match.test-maple.r1.shirt']){
  for(const query of ["UPDATE app_settings SET setting_value='{}' WHERE setting_key=?",'UPDATE app_settings SET is_public=1 WHERE setting_key=?','DELETE FROM app_settings WHERE setting_key=?']){
   mutate=sql=>sql.prepare(query).run(prefix+suffix);
   assert.equal((await send(freeze)).error,'RECHECK');
  }
 }
 for(const suffix of ['capacity.shirt','rights.test-maple.r1.shirt']){
  mutate=sql=>sql.prepare("INSERT INTO app_settings(setting_key,setting_value,is_public) VALUES(?,'{}',1)").run(prefix+suffix);
  assert.equal((await send(freeze)).error,'RECHECK');
 }
 mutate=()=>{};
 assert.equal((await send(freeze)).frozen,true);
});
