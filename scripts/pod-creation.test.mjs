import test from 'node:test';
import assert from 'node:assert/strict';
import {studio} from './pod-studio.mjs';
const prefix='site.admin.printing.v1.';
function fixture(){
 const now=Date.now()-10,design='maple',revision='r1',type='shirt',suffix=design+'.'+revision+'.'+type,variant='printify/41/5/8/91';
 const area={position:'front_dtf',decoration:'dtf',width:3100,height:4100};
 const options={type,route:'printify',variant,area:area.position,x:5,y:10,price:2500,cost:1200};
 const draft={design,revision,options,at:now,variantRevision:1,published:false,dispatchAllowed:false};
 const proof={design,revision,type,draftAt:now,at:now,variant,variantRevision:1,route:'printify',dispatchAllowed:false,published:false,area:options.area,x:5,y:10,price:2500,cost:1200,profit:800,gap:0,areaProof:{...area,revision:1},plan:{image:'a'.repeat(64),width:1000,height:1000,templateW:3100,templateH:4100},holds:['Verify supplier quote, FX and delivery promise']};
 const match={design,revision,type,route:'printify',variant,variantRevision:1,dispatchAllowed:false,reviewedAt:now,at:now,product:42,sku:'NAVY-M',price:2500,original:'b'.repeat(64),print:proof.plan.image,actor:1};
 const rights={history:[{mode:'approve',actor:2,at:now}]},catalog={row:{key:variant,status:'STAGED',revision:1,observedAt:now},areas:[area],shipping:{country:'CA',currency:'USD',first:600,additional:100}};
 const entries=new Map([['draft.'+suffix,draft],['proof.'+suffix,proof],['match.'+suffix,match],['rights.'+suffix,rights],['catalogue.'+variant,catalog]]);
 const product={product_id:42,sku:'NAVY-M',price_cents:2500}; let reads=0;
 const db={prepare(q){assert.match(q,/^(SELECT |INSERT INTO app_settings)/);return{bind(k,body){return {run(){assert.match(q,/^INSERT INTO app_settings/);const key=k.slice(prefix.length);if(entries.has(key))return{meta:{changes:0}};entries.set(key,JSON.parse(body));return{meta:{changes:1}}},first(){reads++;if(q.includes('FROM products')){assert.equal(k,42);return product}const value=entries.get(k.slice(prefix.length));return value?{setting_value:JSON.stringify(value),is_public:0}:null}}}}}};
 const context={readEnabled:true,shopId:'41',bucket:{head:async k=>({size:1024,checksums:{sha256:Uint8Array.from(k.endsWith('a'.repeat(64))?Array(32).fill(170):Array(32).fill(187)).buffer},customMetadata:{operator:'1'}})}};
 const execute=(selected,mode='supplierPacket')=>studio(db,7,{action:'mapping',mode,design,revision,selected},(body,status=200)=>({body,status}),context);
 return {execute,options,draft,proof,match,rights,catalog,product,context,entries,reads:()=>reads};
}
test('selected supplier review is bounded, private and contains no file digests or write capability',async()=>{
 const f=fixture(),r=await f.execute(['shirt','canvas']);assert.equal(r.status,200);assert.equal(r.body.records.length,2);
 assert.deepEqual(r.body.records[0].holds,[]);assert.equal(r.body.records[0].variantId,91);assert.equal(r.body.records[0].nativeProductId,42);
 assert.deepEqual(r.body.records[1].holds,['Private Printify draft required']);assert.equal(f.reads(),12);
 assert.equal(r.body.providerWriteEnabled,false);assert.equal(r.body.routingApproved,false);assert.equal(r.body.uploadRequired,true);
 assert.doesNotMatch(JSON.stringify(r.body),/[ab]{64}|NAVY-M|actor/);
 for(const selected of [[],['shirt','shirt'],['unknown'],['shirt','canvas','mug','hoodie','hat']])assert.equal((await f.execute(selected)).status,400);
});
test('supplier product review fails closed on changed or incomplete evidence',async()=>{
 const mutations=[
  f=>f.catalog.row.revision++,f=>f.catalog.row.observedAt=0,f=>f.catalog.shipping.country='US',
  f=>f.catalog.areas[0].width++,f=>f.proof.at=0,f=>f.proof.draftAt--,f=>f.proof.plan.image='wrong',
  f=>f.proof.holds.push('Below profit or margin target'),f=>f.proof.gap=2,f=>f.product.price_cents++,
  f=>f.match.actor=2,f=>f.rights.history.push({mode:'hold',actor:3,at:Date.now()}),f=>f.rights.history[0].at=0,
  f=>f.draft.dispatchAllowed=true,f=>f.options.x=9999,f=>delete f.draft.at,f=>delete f.match.at,
  f=>f.match.at=f.proof.at-1,f=>f.draft.variantRevision=undefined,f=>f.draft.at=Date.now()+100000
 ];
 for(const mutate of mutations){const f=fixture();mutate(f);const r=await f.execute(['shirt']);assert.equal(r.status,200);assert.ok(r.body.records[0].holds.length,mutate.toString());}
});

test('current archive integrity and exact configured shop fail closed without supplier requests',async()=>{
 for(const mutate of [f=>f.context.shopId='42',f=>f.context.readEnabled=false,f=>delete f.context.bucket,f=>f.context.bucket.head=async()=>null,
  f=>f.context.bucket.head=async()=>({size:5,checksums:{sha256:new Uint8Array(32).buffer},customMetadata:{operator:'2'}}),
  f=>f.context.bucket.head=async()=>{throw Error('unavailable')}]){const f=fixture();mutate(f);assert.ok((await f.execute(['shirt'])).body.records[0].holds.length)}
});

test('private creation intent is idempotent, explicit, exact-evidence bound and never enables dispatch',async()=>{
 const f=fixture(),k='supplierIntent.maple.r1.shirt';
 await f.execute(['shirt']);assert.equal(f.entries.has(k),false);
 let r=await f.execute(['shirt'],'supplierIntent');assert.equal(r.body.records[0].intent,'RECORDED');
 assert.equal(r.body.providerWriteEnabled,false);assert.equal(r.body.routingApproved,false);
 const prior=f.entries.get(k);assert.equal(prior.dispatchAllowed,false);assert.equal(prior.published,false);
 assert.doesNotMatch(JSON.stringify(r.body),new RegExp(prior.digest));
 r=await f.execute(['shirt'],'supplierIntent');assert.equal(r.body.records[0].intent,'EXISTS');
 f.catalog.shipping.first++;r=await f.execute(['shirt'],'supplierIntent');assert.equal(r.body.records[0].intent,'CONFLICT');assert.equal(f.entries.get(k),prior);
 f.catalog.areas[0].width++;r=await f.execute(['shirt'],'supplierIntent');assert.equal(r.body.records[0].intent,'HELD');
 assert.equal(f.entries.get(k),prior);
});

test('parallel intent recording cannot duplicate or overwrite private evidence',async()=>{
 const f=fixture(),k='supplierIntent.maple.r1.shirt';
 const rows=await Promise.all([f.execute(['shirt'],'supplierIntent'),f.execute(['shirt'],'supplierIntent')]);
 assert.equal(rows.filter(r=>r.body.records[0].intent==='RECORDED').length,1);
 assert.ok(rows.every(r=>['RECORDED','EXISTS','RECHECK'].includes(r.body.records[0].intent)));
 const first=f.entries.get(k);await f.execute(['canvas'],'supplierIntent');assert.equal(f.entries.get(k),first);
 assert.equal(f.entries.has('supplierIntent.maple.r1.canvas'),false);
});

test('read-only reconciliation distinguishes current, conflicting and held intents without writes',async()=>{
 const f=fixture(),k='supplierIntent.maple.r1.shirt';
 assert.equal((await f.execute(['shirt'])).body.records[0].intent,'NONE');
 assert.equal(f.entries.has(k),false);
 await f.execute(['shirt'],'supplierIntent');
 const prior=f.entries.get(k),snapshot=JSON.stringify(prior);
 assert.equal((await f.execute(['shirt'])).body.records[0].intent,'CURRENT');
 f.catalog.shipping.first++;
 assert.equal((await f.execute(['shirt'])).body.records[0].intent,'CONFLICT');
 f.catalog.shipping.first--;
 f.rights.history.push({mode:'hold',actor:3,at:Date.now()});
 assert.equal((await f.execute(['shirt'])).body.records[0].intent,'HELD');
 assert.equal(JSON.stringify(f.entries.get(k)),snapshot);
 f.entries.delete('draft.maple.r1.shirt');
 assert.equal((await f.execute(['shirt'])).body.records[0].intent,'HELD');
 assert.equal(JSON.stringify(f.entries.get(k)),snapshot);
});
test('malformed private intent never reconciles as current or idempotently existing',async()=>{
 for(const mutate of [p=>delete p.actor,p=>p.at=0,p=>p.at=Date.now()+100000,p=>p.published=true]){
  const f=fixture(),k='supplierIntent.maple.r1.shirt';await f.execute(['shirt'],'supplierIntent');
  const prior=f.entries.get(k);mutate(prior);
  assert.equal((await f.execute(['shirt'])).body.records[0].intent,'CONFLICT');
  assert.equal((await f.execute(['shirt'],'supplierIntent')).body.records[0].intent,'CONFLICT');
  assert.equal(f.entries.get(k),prior);
 }
});
