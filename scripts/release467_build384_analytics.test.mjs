import test from 'node:test';import assert from 'node:assert/strict';
import {sample,summarize} from '../functions/api/admin/_lib/operationsAnalytics.js';
test('caps every report and exposes incomplete sample instead of global counts',()=>{
 const projects=sample({results:Array.from({length:101},(_,i)=>({creative_work_project_id:i+1,project_status:'active'}))});
 const empty=()=>sample({results:[]});
 const report=summarize({projects,requests:empty(),work:empty(),materials:empty(),calendar:empty(),commission:empty(),finance:empty()});
 assert.equal(projects.rows.length,100);assert.equal(projects.truncated,true);
 assert.equal(report.any_truncated,true);assert.equal(report.count_is_global,false);
 assert.equal(report.history_complete,false);assert.equal(report.modules.projects.active,100);
});
test('never treats reservations as postings or sums unlike stock units',()=>{
 const empty=()=>sample({results:[]});
 const materials=sample({results:[{original_stock_quantity:4,released_stock_quantity:1},{original_stock_quantity:20,released_stock_quantity:10}]});
 const s=summarize({projects:empty(),requests:empty(),work:empty(),materials,calendar:empty(),commission:empty(),finance:empty()});
 assert.equal(s.modules.materials.open_reservations,2);
 assert.equal(s.modules.materials.unreleased_stock_units,null);
 assert.equal(s.modules.materials.inventory_cost_postings_created,0);
});

import {signWorkshopSummary810,reviewWorkshopReceipts810} from '../functions/api/admin/_lib/operationsAnalytics.js';
const hx=b=>Buffer.from(b).toString('hex');
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const bytes=v=>new TextEncoder().encode(stable(v));
const digest=async v=>hx(await crypto.subtle.digest('SHA-256',bytes(v)));
test('810 signed aggregate excludes private source rows and separates receiver/auditor claims',async()=>{
 const now=Date.now(),empty=()=>sample({results:[]});
 const source=summarize({projects:sample({results:[{creative_work_project_id:999,project_title:'PRIVATE',project_status:'active'}]}),requests:empty(),work:empty(),materials:empty(),calendar:empty(),commission:empty(),finance:empty()});
 const key=()=>crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const [sourceKey,receiver,auditor]=await Promise.all([key(),key(),key()]);
 const signer=async b=>new Uint8Array(await crypto.subtle.sign('Ed25519',sourceKey.privateKey,b));
 const target='ai-data-platform',auditorId='rosevear-comms-hub',challenge='a'.repeat(64),sourceCommit='b'.repeat(40);
 const proof=await signWorkshopSummary810(source,{target,challenge,sourceCommit,signer,now});
 assert.ok(proof);assert.equal(proof.receiverVerified,false);assert.equal(proof.networkSent,false);
 assert.doesNotMatch(JSON.stringify(proof.envelope.payload.aggregate),/PRIVATE|999|custom_requests|customer_review/);
 assert.equal(proof.envelope.payload.aggregate.counts.activeProjects,1);
 assert.equal(await crypto.subtle.verify('Ed25519',sourceKey.publicKey,Buffer.from(proof.envelope.signature,'hex'),bytes(proof.envelope.payload)),true);
 assert.equal(await signWorkshopSummary810(source,{target:'yw',challenge,sourceCommit,signer,now}),null);
 const expected={target,auditor:auditorId,sourceCommit,challenge,summaryDigest:proof.summaryDigest,eventId:proof.envelope.payload.eventId,issuedAtMs:now};
 const pin=async(issuer,k)=>{const spki=new Uint8Array(await crypto.subtle.exportKey('spki',k.publicKey));return {issuer,spki,spkiSha256:hx(await crypto.subtle.digest('SHA-256',spki)),revoked:false,independentEnrollment:true,validFromMs:now-1000,validUntilMs:now+60000}};
 const pins={[target]:await pin(target,receiver),[auditorId]:await pin(auditorId,auditor)};
 const wrap=async(p,k)=>({payload:p,signature:hx(await crypto.subtle.sign('Ed25519',k.privateKey,bytes(p)))});
 const common={audience:'devilndove',sourceCommit,challenge,summaryDigest:expected.summaryDigest,eventId:expected.eventId,receiptId:crypto.randomUUID(),issuedAtMs:now+1,expiresAtMs:now+59999,customerDataIncluded:false,authorizesAction:false,recordDigest:'c'.repeat(64)};
 const receipt=await wrap({...common,schema:'rosevear.dnd.workshop-receipt810.v1',issuer:target,committedAtMs:now},receiver);
 const readback=await wrap({...common,schema:'rosevear.dnd.workshop-readback810.v1',issuer:auditorId,receiptDigest:await digest(receipt),readbackAtMs:now+1},auditor);
 const input={receipt,readback,expected,pins,now:now+2};
 const result=await reviewWorkshopReceipts810(input);assert.equal(result.signedClaimsCorrelated,true);assert.equal(result.receiverAcceptanceVerified,false);assert.equal(result.operationalAck,false);
 assert.equal((await reviewWorkshopReceipts810({...input,expected:{...expected,challenge:'d'.repeat(64)}})).signedClaimsCorrelated,false);
 assert.equal((await reviewWorkshopReceipts810({...input,readback:{...readback,signature:'0'.repeat(128)}})).signedClaimsCorrelated,false);
 assert.equal((await reviewWorkshopReceipts810({...input,pins:{...pins,[auditorId]:{...pins[auditorId],revoked:true}}})).signedClaimsCorrelated,false);
 assert.equal((await reviewWorkshopReceipts810({...input,now:now+60000})).signedClaimsCorrelated,false);
 assert.equal((await reviewWorkshopReceipts810({...input,readback:null})).signedClaimsCorrelated,false);
});

import {onRequestGet as analytics} from '../functions/api/admin/system-operations-analytics.js';
import {generateKeyPairSync} from 'node:crypto';

test('810 signed request never falls back to ordinary analytics, even with an incomplete scope',async()=>{
 const path='https://synthetic.invalid/api/admin/system-operations-analytics';
 const challenge='5'.repeat(64),sourceCommit='a'.repeat(40);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const key=await crypto.subtle.importKey('spki',publicKey.export({format:'der',type:'spki'}),'Ed25519',false,['verify']);
 let reads=0,fail=false;
 const DB={prepare(sql){
   assert.match(sql,/^\s*SELECT/i);
   return {
     bind(){return this},
     first:async()=>({user_id:1,resolved_user_id:1,is_active:1,role:'admin'}),
     all:async()=>{
       assert.match(sql,/LIMIT 101$/);
       reads++;
       if(fail && sql.includes('FROM creative_work_projects'))return {success:false};
       return {success:true,results:Array.from({length:101},()=>({project_status:'active',private:'DO_NOT_SEND'}))};
     }
   };
 }};
 const env={DB,CF_PAGES_COMMIT_SHA:sourceCommit,ROSEVEAR_WORKSHOP_SUMMARY_ENABLED:'true',
   ROSEVEAR_WORKSHOP_SUMMARY_PRIVATE_KEY_PEM:privateKey.export({format:'pem',type:'pkcs8'})};
 const run=(params,settings=env,auth=true)=>analytics({env:settings,request:new Request(path+'?'+params,
   {headers:auth?{Authorization:'Bearer synthetic-only'}:{}})});
 const query='review=signed-workshop-summary&challenge='+challenge+'&target=';
 assert.equal((await run(query+'ai-data-platform',env,false)).status,401);
 for(const bad of ['target=ai-data-platform','challenge='+challenge,'review=unknown',
   'review=ordinary&'+query+'ai-data-platform',query+'yw',query+'ai-data-platform&extra=1']){
   assert.equal((await run(bad)).status,400);
 }
 assert.equal((await run(query+'ai-data-platform',{DB})).status,503);
 assert.equal(reads,0);
 for(const target of ['ai-data-platform','rosevear-comms-hub','rosevear-ai-hub']){
   const result=await run(query+target);
   assert.equal(result.status,200);
   assert.match(result.headers.get('cache-control'),/no-store/);
   const data=await result.json();
   assert.equal(data.networkSent,false);
   assert.equal(data.receiverVerified,false);
   assert.equal(data.committedReadbackVerified,false);
   assert.ok(!JSON.stringify(data).includes('DO_NOT_SEND'));
   const {payload,signature}=data.envelope;
   assert.equal(payload.audience,target);
   assert.equal(payload.sourceCommit,sourceCommit);
   assert.equal(payload.challenge,challenge);
   assert.equal(payload.aggregate.counts.activeProjects,100);
   assert.equal(payload.aggregate.limits.projects.truncated,true);
   assert.ok(await crypto.subtle.verify('Ed25519',key,Buffer.from(signature,'hex'),bytes(payload)));
 }
 assert.equal(reads,21);
 assert.equal((await (await run('')).json()).modules.projects.active,100);
 fail=true;
 const incomplete=await run(query+'ai-data-platform');
 assert.equal(incomplete.status,503);
 assert.equal((await incomplete.json()).envelope,undefined);
});
