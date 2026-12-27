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
    variantId:91,title:'White 11oz',approved:false}]);
  assert.deepEqual(calls.map(x=>x[0]),['https://api.printify.com/v1/shops.json',
    'https://api.printify.com/v1/catalog/blueprints/5/print_providers/8/variants.json']);
  for(const [,i] of calls){
    assert.equal(i.method,'GET');assert.equal(i.redirect,'error');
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
  for(const status of [301,401,403,429,500,200]){
    let count=0;
    const client=printifyReader(env,async()=>{count++;return new Response(env.PRINTIFY_API_TOKEN,{status})});
    await assert.rejects(client.verifyShop(),e=>!e.message.includes(env.PRINTIFY_API_TOKEN));
    assert.equal(count,1);
  }
  await assert.rejects(printifyReader(env,async()=>{throw Error(env.PRINTIFY_API_TOKEN)}).verifyShop(),
    /^Error: TRANSPORT_UNAVAILABLE$/);
});
