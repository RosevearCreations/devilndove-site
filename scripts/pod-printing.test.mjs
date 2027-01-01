import test from 'node:test';
import assert from 'node:assert/strict';
import {planLine,rehearsal} from './pod-planning.mjs';
import {printifyReader} from './pod-printify.mjs';

const line={productId:42,variant:'maple-mug-11oz',quantity:12,designRevision:'maple-2',
  retailCadCents:2400,maxDays:8,destination:'ON',mode:'HYBRID',stage:'QUOTE',
  private:false,approved:true,overflowApproved:true};
const offer={...line,supplier:'printify',country:'CA',enabled:true,qualityApproved:true,
  finishedGoods:true,quoteCurrent:true,marginApproved:true,days:7,landedCadCents:1490};
const busy={available:true,remaining:5}, free={available:true,remaining:12};
const plan=(changes={},o=offer)=>planLine({...line,...changes},busy,[o]);

test('workshop capacity, planned pause and explicit overflow',()=>{
  assert.equal(planLine(line,free,[offer]).route,'IN_HOUSE');
  assert.equal(plan().supplier,'printify');
  assert.equal(planLine(line,{...free,available:false},[offer]).route,'PRINT_ON_DEMAND');
  assert.equal(plan({mode:'IN_HOUSE'}).route,'HOLD');
  assert.equal(plan({mode:'SPECIAL_ORDER'}).reason,'MANUAL_QUOTE');
  assert.equal(planLine({...line,mode:'PRINT_ON_DEMAND'},free,[offer]).supplier,'printify');
  assert.equal(planLine(line,busy,[{...offer,country:'US',supplier:'alternate'},offer]).supplier,'printify');
});
test('no private art, unapproved overflow or post-checkout changes',()=>{
  for(const changes of [{private:true},{private:undefined},{stage:'PAID'},{quantity:0},
      {overflowApproved:false},{mode:'UNMAPPED'},{approved:false}])
    assert.equal(plan(changes).route,'HOLD');
});
test('reject incompatible, stale, unprofitable or late offers',()=>{
  for(const patch of [{productId:41},{variant:'blue'},{quantity:11},{designRevision:'old'},
      {destination:'QC'},{finishedGoods:false},{days:9},{qualityApproved:false},
      {marginApproved:false},{retailCadCents:2500},{enabled:false},{quoteCurrent:false}])
    assert.equal(plan({},{...offer,...patch}).route,'HOLD');
});
test('simulate authorized lines once without submitting production',()=>{
  const submit=rehearsal(), event={orderRef:'TEST-1',lineRef:'TEST-2',plan:plan(),approved:true,paid:true};
  for(const change of [{paid:false},{approved:false},{orderRef:'real'},{plan:plan({private:true})}])
    assert.equal(submit({...event,...change}),'HOLD');
  assert.equal(event.plan.dispatchAllowed,false);
  assert.equal(submit(event),'SIMULATED_ONLY');
  assert.equal(submit(event),'DUPLICATE');
  assert.equal(submit({...event,plan:plan({},{...offer,supplier:'other'})}),'CONFLICT');
});
const env={PRINTIFY_API_TOKEN:'fictional-test-only',PRINTIFY_SHOP_ID:'41'};
const shop={id:41,sales_channel:'custom_integration'};
const fixture=body=>printifyReader(env,async()=>Response.json(body));
test('authenticate only to fixed Printify URLs, discard other account data',async()=>{
  const calls=[];
  const reader=printifyReader(env,async(url,init)=>{
    calls.push([url,init]);
    return Response.json(calls.length===1?[{id:70},shop]:{variants:[{id:91,title:'White 11oz'}]});
  });
  assert.deepEqual(await reader.verifyShop(),{supplier:'printify',shopId:41,dispatchAllowed:false});
  assert.deepEqual(await reader.selectedVariants(5,8),[{supplier:'printify',blueprint:5,provider:8,
    variantId:91,title:'White 11oz',areas:[],approved:false}]);
  assert.deepEqual(calls.map(x=>x[0]),['https://api.printify.com/v1/shops.json',
    'https://api.printify.com/v1/catalog/blueprints/5/print_providers/8/variants.json']);
  for(const [,i] of calls){
    assert.equal(i.method,'GET');assert.equal(i.redirect,'manual');
    assert.equal(i.headers.Authorization,'Bearer '+env.PRINTIFY_API_TOKEN);
    assert.ok(i.headers['User-Agent']);assert.ok(i.signal);
  }
  assert.ok(!JSON.stringify(reader).includes(env.PRINTIFY_API_TOKEN));
});
test('no implicit production access, invalid shops or mixed variants',async()=>{
  for(const config of [{},{...env,PRINTIFY_SHOP_ID:'41x'},{...env,PRINTIFY_API_TOKEN:' '}])
    assert.throws(()=>printifyReader(config,async()=>{}),/CONFIG_REQUIRED/);
  assert.throws(()=>printifyReader(env),/CONFIG_REQUIRED/);
  for(const rows of [[],[shop,shop],[{...shop,id:2}],[{...shop,sales_channel:'etsy'}]])
    await assert.rejects(fixture(rows).verifyShop(),/SHOP_MISMATCH/);
  await assert.rejects(fixture({}).selectedVariants('../',8),/INVALID_SELECTION/);
  const v={id:3,title:'Medium'};
  await assert.rejects(fixture({variants:[v,v]}).selectedVariants(1,2),/INVALID_VARIANT/);
});
test('no secret reflection, automatic retry or redirect follow',async()=>{
  for(const status of [301,302,303,307,308,401,403,429,500,200]){
    let count=0;
    const client=printifyReader(env,async()=>{count++;return new Response(env.PRINTIFY_API_TOKEN,{status})});
    await assert.rejects(client.verifyShop(),e=>!e.message.includes(env.PRINTIFY_API_TOKEN));
    assert.equal(count,1);
  }
  await assert.rejects(printifyReader(env,async()=>{throw Error(env.PRINTIFY_API_TOKEN)}).verifyShop(),
    /^Error: TRANSPORT_UNAVAILABLE$/);
});

import {stage,quote,review} from './pod-capacity-review.mjs';
const now=Date.UTC(2026,11,27,12);
const snapshot={shopId:41,provider:8,blueprint:5,complete:true,observedAt:now,selected:[91],
 variants:[{supplier:'printify',blueprint:5,provider:8,variantId:91,title:'White 11oz'}]};
const q={...line,key:'printify/41/5/8/91',revision:1,quotedAt:now,expiresAt:now+60000,
 currency:'USD',fxAt:now,fxSource:'synthetic',cadMicrosPerUnit:1400000,unitCost:700,
 shippingCost:1500,supplierTax:0,shippingCollectedCad:1200,taxCollectedCad:3900,
 packagingCad:600,handlingCad:900,feeBps:290,fixedFeeCad:30,minimumMarginBps:3000,
 minimumProfitCad:5000,settledSupplierFundsCad:15000,country:'CA',days:7,
 enabled:true,mappingApproved:true,qualityApproved:true,finishedGoods:true};
const art=q.artwork={productId:42,variant:line.variant,designRevision:line.designRevision,key:q.key,revision:1,
 original:{private:true,immutable:true,hash:'a'.repeat(64)},
 derivative:{source:'a'.repeat(64),authorized:true,hash:'b'.repeat(64),width:900,height:600},
 area:{position:'front',width:1000,height:700,template:'c'.repeat(64)},x:100,y:100,
 proof:{approved:true,hash:'d'.repeat(64),source:'b'.repeat(64),key:q.key,revision:1,
 template:'c'.repeat(64),position:'front',x:100,y:100,width:900,height:600,areaWidth:1000,areaHeight:700}};
const batch={line,workshop:busy,snapshot,quotes:[q]};
const staged=stage(snapshot,[],now);
test('selected catalogue snapshot is isolated, repeatable and never publishes',async()=>{
 const reader=fixture({variants:[{id:91,title:'White 11oz'},{id:99,title:'Other'}]});
 const variants=await reader.selectedVariants(5,8);
 assert.deepEqual(stage({...snapshot,variants},staged,now),staged);
 assert.equal(staged.length,1);assert.equal(staged[0].published,false);
 const retired=stage({...snapshot,variants:[],observedAt:now+1},staged,now+1);
 assert.equal(retired[0].status,'MISSING');assert.equal(retired[0].revision,2);
 assert.throws(()=>quote(line,retired[0],q,now+1),/VARIANT_REVIEW/);
 for(const patch of [{complete:false},{provider:9},{selected:[91,91]},
   {variants:[]},{observedAt:now-1},{variants:[...variants,...variants]}])
   assert.throws(()=>stage({...snapshot,...patch},staged,now));
});
test('CAD profit excludes collected tax and includes supplier funding and processing',()=>{
 const report=review(batch,now);
 assert.deepEqual(report.estimates[0],{artwork:"MATCHED",key:q.key,revenue:30000,gross:33900,dueCad:13860,fees:1014,
   total:16374,profit:13626,marginBps:4542,marginApproved:true,cashGap:0,reviewOnly:true,dispatchAllowed:false});
 assert.equal(report.decision.selectionKey,q.key);
 assert.equal(report.decision.dispatchAllowed,false);
 assert.equal(review({...batch,workshop:free},now).decision.route,'IN_HOUSE');
 assert.equal(quote(line,staged[0],{...q,currency:'CAD'},now).dueCad,9900);
});
test('insufficient funding, changed conditions and missing evidence prevent routing',()=>{
 for(const patch of [{settledSupplierFundsCad:13000},{minimumMarginBps:4543},
    {minimumProfitCad:13627},{qualityApproved:false},{mappingApproved:false},{days:9}])
   assert.equal(review({...batch,quotes:[{...q,...patch}]},now).decision.route,'HOLD');
 for(const patch of [{fxAt:now-90000000},{currency:'EUR'},{revision:2},{expiresAt:now},
    {quantity:1},{designRevision:'other'},{feeBps:-1},{unitCost:0},{shippingCost:null}])
   assert.throws(()=>review({...batch,quotes:[{...q,...patch}]},now));
 assert.throws(()=>review({...batch,quotes:[q,q]},now),/DUPLICATE_QUOTE/);
});

test('artwork evidence must match template, placement, approved source and variant',()=>{
 for(const artwork of [null,{...art,key:'other'},{...art,designRevision:'old'},
  {...art,original:{...art.original,private:false}},
  {...art,derivative:{...art.derivative,authorized:false}},
  {...art,derivative:{...art.derivative,source:'e'.repeat(64)}},
  ...[{x:-1},{x:101},{y:101},{y:0.1},{x:99}].map(p=>({...art,...p})),
  ...[{approved:false},{key:'other'},{position:'back'},{source:null},{revision:2},{template:'f'.repeat(64)},
   {areaWidth:1001}].map(m=>({...art,proof:{...art.proof,...m}}))]){
   const result=review({...batch,quotes:[{...q,artwork}]},now);
   assert.equal(result.decision.route,'HOLD');
   assert.notEqual(result.estimates[0].artwork,'MATCHED');
   assert.ok(!JSON.stringify(result).includes(art.original.hash));
 }
 assert.equal(review({...batch,workshop:free,quotes:[{...q,artwork:null}]},now).decision.route,'IN_HOUSE');
});


import {checkoutLines} from '../functions/api/_lib/checkoutLines.js';
import {reconcile,example as shipmentExample} from '../assets/printing/shipments.js';
test('mixed parcel plan preserves native credit and checkout totals',()=>{
 const x=shipmentExample(), before=structuredClone(x);
 const result=reconcile(x);
 assert.equal(result.total,checkoutLines(x.order,x.items)[0].price_data.unit_amount);
 assert.equal(result.holds,1);
 assert.deepEqual(x,before);
 x.order.discount_cents=0;x.order.total_cents+=2000;
 assert.equal(reconcile(x).total,checkoutLines(x.order,x.items).reduce((s,i)=>s+i.price_data.unit_amount*i.quantity,0));
});
test('reject unallocated, excess, substituted or repriced goods and shipping',()=>{
 for(const mutate of [x=>x.parcels.pop(),x=>x.parcels[1].parts[0].quantity++,x=>x.parcels[0].route='PRINT_ON_DEMAND',
 x=>x.items[0].unit_price_cents++,x=>x.parcels[0].shipping_cents++,x=>x.order.total_cents++,x=>x.items[0].promised='2027-02-30']){
  const x=shipmentExample();mutate(x);assert.throws(()=>reconcile(x));
 }
});
test('one line in two parcels with a late delivery',()=>{
 const x=shipmentExample(),p=x.parcels[1];
 p.parts[0].quantity=1;
 x.parcels.push({...p,id:'TEST-extra',shipping_cents:0,expected:'2027-01-11'});
 assert.equal(reconcile(x).holds,2);
});
test('hold uncertain deliveries, deduplicate, reject conflicts and reconcile before shipping',()=>{
 const x=shipmentExample(),e=x.events.at(-1);
 x.events.push({...e});
 assert.equal(reconcile(x).duplicates,1);
 for(const change of [{state:'failed'},{id:'TEST-other',state:'shipped',tracking:'TEST-track'},{order:'TEST-other'}]){
  assert.throws(()=>reconcile({...x,events:[...x.events,{...e,...change}]}));
 }
 x.events.push({...e,id:'TEST-check',state:'confirmed'},{...e,id:'TEST-send',state:'shipped',tracking:'TEST-456'},
  {...e,id:'TEST-done',state:'delivered'});
 assert.equal(reconcile(x).delivered,1);
 assert.equal(reconcile(x).holds,0);
 x.events.push({...e,id:'TEST-return',state:'returned'});
 assert.equal(reconcile(x).holds,1);
});

test('Printify decoded provider responses cannot exceed the bounded JSON reader or stream invalid UTF-8',async()=>{
 let cancelled=false;
 const large=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(140000));},cancel(){cancelled=true}});
 await assert.rejects(printifyReader(env,async()=>new Response(large,{headers:{'Content-Length':'1'}})).verifyShop(),/^Error: INVALID_RESPONSE$/);
 assert.equal(cancelled,true);
 await assert.rejects(printifyReader(env,async()=>new Response('[]',{headers:{'Content-Length':'262145'}})).verifyShop(),/^Error: INVALID_RESPONSE$/);
 await assert.rejects(printifyReader(env,async()=>new Response(Uint8Array.from([0xff,0xfe]))).verifyShop(),/^Error: INVALID_RESPONSE$/);
 const bytes=new TextEncoder().encode(JSON.stringify([{id:41,title:'Devil n Dove',sales_channel:'custom_integration'}]));
 const stream=new ReadableStream({start(c){c.enqueue(bytes.subarray(0,10));c.enqueue(bytes.subarray(10));c.close()}});
 const result=await printifyReader(env,async()=>new Response(stream)).verifyShop();
 assert.equal(result.shopId,41);assert.equal(result.dispatchAllowed,false);
});

test('supplier placeholder evidence only retains bounded exact position, decoration and dimensions',async()=>{
 const p={position:'front_dtf',decoration_method:'dtf',width:3100,height:4100,irrelevant:'discard'};
 const read=async placeholders=>(await fixture({variants:[{id:91,title:'Navy',placeholders}]}).selectedVariants(5,8))[0].areas;
 assert.deepEqual(await read([p]),[{position:'front_dtf',decoration:'dtf',width:3100,height:4100}]);
 for(const invalid of [[p,p],[{...p,width:0}],[{...p,height:20001}],[{...p,position:'../'}],[{...p,decoration_method:undefined}],Array(31).fill(p)]){
   assert.deepEqual(await read(invalid),[]);
 }
});

import {saveSelection} from './pod-studio.mjs';
test('persisted catalogue snapshots refuse changed shipping or print areas at the same observation time',async()=>{
 const key='printify/41/5/8/91',first=Date.now()-100;
 const area={position:'front',decoration:'dtf',width:1000,height:1000};
 const variant={supplier:'printify',blueprint:5,provider:8,variantId:91,title:'Fixture',areas:[area]};
 const snap={shopId:41,blueprint:5,provider:8,selected:[91],variants:[variant],observedAt:first,complete:true};
 const rates=new Map([[91,{country:'CA',currency:'CAD',first:500,additional:100}]]);
 let stored=null,writes=0;
 const db={prepare(q){return {bind(...args){return {first:()=>stored?{setting_value:stored,is_public:0}:null,run:()=>{
  if(q.startsWith('INSERT')){if(stored)return {meta:{changes:0}};stored=args[1];}
  else {assert.equal(args[3],stored);stored=args[0];}
  writes++;return{meta:{changes:1}};
 }}}}}};
 const [one]=await saveSelection(db,1,snap,rates);assert.equal(one.row.revision,1);assert.equal(writes,1);
 const [repeat]=await saveSelection(db,2,snap,rates);assert.deepEqual(repeat,one);assert.equal(writes,1);
 const changed=new Map([[91,{...rates.get(91),first:600}]]);
 assert.deepEqual(await saveSelection(db,2,snap,changed),[{key,error:'REFRESH_CONFLICT'}]);
 assert.deepEqual(await saveSelection(db,2,{...snap,variants:[{...variant,areas:[{...area,width:1100}]}]},rates),[{key,error:'REFRESH_CONFLICT'}]);
 assert.equal(writes,1);assert.deepEqual(JSON.parse(stored),one);
 const [two]=await saveSelection(db,2,{...snap,observedAt:first+1},changed);
 assert.equal(two.row.revision,2);assert.equal(two.shipping.first,600);assert.equal(two.history.length,2);assert.equal(writes,2);
 assert.deepEqual(await saveSelection(db,2,snap,rates),[{key,error:'RECHECK'}]);assert.equal(writes,2);
});
