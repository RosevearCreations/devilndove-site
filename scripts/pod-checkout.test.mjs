import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutLines} from '../functions/api/_lib/checkoutLines.js';
import {onRequestPost} from '../functions/api/checkout-prepare-payment.js';
const items=[{product_name:'Workshop ring',quantity:1,unit_price_cents:5000,line_subtotal_cents:5000},
 {product_name:'Printed mug',quantity:2,unit_price_cents:2400,line_subtotal_cents:4800}];
const order={order_id:42,order_number:'TEST-42',customer_email:'test@example.invalid',
 currency:'CAD',subtotal_cents:9800,shipping_cents:900,tax_cents:1391,
 discount_cents:1000,total_cents:11091,payment_status:'pending'};
test('every partial credit preserves the exact native balance, even against shipping and tax',()=>{
 for(let credit=0;credit<=12091;credit++){
  const total=12091-credit;
  const lines=checkoutLines({...order,discount_cents:credit,total_cents:total},items);
  if(!total){assert.equal(lines,null);continue}
  assert.equal(lines.length,credit?1:4);
  assert.equal(lines.reduce((n,l)=>n+l.quantity*l.price_data.unit_amount,0),total);
 }
 for(const patch of [{subtotal_cents:100},{discount_cents:-1},{total_cents:11092},
    {shipping_cents:null},{tax_cents:1.1},{currency:null}])
  assert.equal(checkoutLines({...order,...patch},items),null);
 assert.equal(checkoutLines(order,[]),null);
 assert.equal(checkoutLines(order,[{unit_price_cents:4900,quantity:2.0+0.1}]),null);
});
async function prepare({provider='stripe',host='localhost',patch={},pending={},ledger=null,lines=items}={}){
 const payment={payment_id:5,payment_status:'pending',currency:'CAD',amount_cents:11091,...pending};
 const writes=[];
 const DB={prepare:sql=>({bind:()=>({
   first:async()=>sql.includes('FROM app_settings')?null:sql.includes('SELECT payment_id FROM payments')?ledger:sql.includes('FROM orders')?{...order,...patch}:payment,
   all:async()=>({results:sql.includes('FROM order_items')?lines:[payment]}),
   run:async()=>{writes.push(sql);return {}}
 })})};
 const request=new Request('https://'+host+'/api/checkout-prepare-payment',
  {method:'POST',body:JSON.stringify({provider,order_id:42,total_cents:1})});
 const env={DB,DND_ENVIRONMENT:'development',PAYMENT_PROVIDER_EXECUTION_MODE:'development-explicit',
  STRIPE_SECRET_KEY:'sk_test_'+'fixture',PAYPAL_CLIENT_ID:'fixture',PAYPAL_SECRET:'fixture',PAYPAL_ENV:'sandbox'};
 const response=await onRequestPost({env,request});
 return {status:response.status,writes,json:await response.json()};
}
test('production, paid, stale, zero and inconsistent orders make no remote calls or local writes',async t=>{
 const remote=t.mock.method(globalThis,'fetch',async()=>{throw Error()});
 for(const provider of ['paypal','stripe']){
  for(const opts of [{host:'devilndove.com'},{patch:{payment_status:'paid'}},{pending:{amount_cents:12091}},
   {pending:{currency:'USD'}},{pending:{payment_status:'authorized'}},{lines:items.slice(0,1)},
   {patch:{total_cents:0,discount_cents:12091}},{patch:{total_cents:1}}]){
   const result=await prepare({provider,...opts});
   assert.equal(result.status,opts.host?423:409);
   assert.equal(result.writes.length,0);
  }
 }
 assert.equal(remote.mock.callCount(),0);
});
test('only the outstanding amount reaches the simulated Stripe and PayPal requests',async t=>{
 const remote=t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(url.includes('oauth2'))return Response.json({access_token:'fixture'});
  if(url.includes('stripe.com')){
   const form=new URLSearchParams(init.body);
   assert.equal(form.get('line_items[0][price_data][unit_amount]'),'11091');
   assert.equal(form.get('line_items[0][quantity]'),'1');
   assert.equal(form.has('line_items[1][quantity]'),false);
   return Response.json({id:'test',url:'https://example.invalid/'});
  }
  assert.equal(JSON.parse(init.body).purchase_units[0].amount.value,'110.91');
  return Response.json({id:'test',links:[{rel:'approve',href:'https://example.invalid/'}]});
 });
 for(const provider of ['stripe','paypal']){
  const r=await prepare({provider});
  assert.equal(r.status,200,JSON.stringify(r.json));
  assert.ok(r.writes.every(sql=>/UPDATE (payments|orders)/.test(sql)));
 }
 assert.equal(remote.mock.callCount(),3);
});

test('mixed baskets refuse offsetting line changes and conflicting payment records',async t=>{
 const remote=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected provider request')});
 for(const provider of ['stripe','paypal']){
  for(const payment_status of ['Captured',' completed ','authorized','succeeded','partially_refunded','disputed','chargeback']){
   const result=await prepare({provider,patch:{payment_status}});
   assert.equal(result.json.code,'PAYMENT_ALREADY_SETTLED');assert.equal(result.writes.length,0);
  }
  const offset=items.map((item,i)=>({...item,line_subtotal_cents:item.line_subtotal_cents+(i?100:-100)}));
  for(const lines of [offset,[{...items[0],line_subtotal_cents:null},items[1]]]){
   const result=await prepare({provider,lines});
   assert.equal(result.json.code,'ORDER_BALANCE_REVIEW');assert.equal(result.writes.length,0);
  }
  const result=await prepare({provider,ledger:{payment_id:9}});
  assert.equal(result.json.code,'PAYMENT_LEDGER_REVIEW');assert.equal(result.writes.length,0);
 }
 assert.equal(remote.mock.callCount(),0);
});
