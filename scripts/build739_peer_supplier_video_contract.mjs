import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequestGet} from '../functions/api/admin/privacy-readiness-734.js';

const root='https://devilndove.com',url=root+'/api/admin/privacy-readiness-734?review=peer739';
const admin={ddModuleAccess:{allowed:true,user:{user_id:8,is_active:1,role:'admin'}}};
import {moduleKeyForPath} from '../functions/api/_lib/appModuleRoutes.js';
// The live middleware only supplies ddModuleAccess for registered routes.
for(const route of [root+'/api/admin/privacy-retry-730',root+'/api/admin/privacy-command-centre-733',url,root+'/api/admin/privacy-readiness-734?review=recovery735',
 root+'/api/admin/recovery-inbox-pilot-736']){
 assert.equal(moduleKeyForPath(new URL(route).pathname),'it-platform');
}
for(const access of [{allowed:false,user:admin.ddModuleAccess.user},
 {allowed:true,user:{user_id:8,is_active:0,role:'admin'}},
 {allowed:true,user:{user_id:8,is_active:1,role:'member'}}]){
 const result=await onRequestGet({request:new Request(url),env:{},data:{ddModuleAccess:access}});
 assert.equal(result.status,401);
}
let called=0;
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>{called++;throw Error('No external peer calls permitted in offline source gate')};
try{
 const anonymous=await onRequestGet({request:new Request(url),env:{},data:{}});
 assert.equal(anonymous.status,401);
 const missing=await onRequestGet({request:new Request(url),env:{},data:admin});
 assert.equal(missing.status,503);
 let counts=0;
 const db={prepare(sql){assert.ok(sql.startsWith('SELECT'));return {bind(...values){
  assert.ok(['ai-data-platform','rosevear-ai-hub','rosevear-comms-hub'].includes(values[0]));
  return {async first(){counts++;return {verified:0,queued:0}}};
 }};}};
 const x=await onRequestGet({request:new Request(url),env:{DB:db},data:admin});
 assert.equal(x.status,200);const p=await x.json();
 assert.equal(p.build,739);
 assert.equal(p.status,'HOLD_MISSING_OR_STALE_ORIGINAL_MASTER_PROOFS');
 assert.equal(p.required_peers,3);assert.equal(p.configured_peers,0);
 assert.equal(p.current_local_signed_proofs,0);
 assert.deepEqual(p.peers.map(q=>q.peer_app),['ai-data-platform','rosevear-ai-hub','rosevear-comms-hub']);
 assert.ok(p.peers.every(q=>q.state==='HOLD_PEER_CONFIG_REQUIRED' &&
 q.next_step==='ENROLL_ORIGINAL_CONFIG_PRIVATELY'&&q.independent_receiver_owner_attested===false));
 assert.equal(p.independent_three_master_receiver_ack_verified,false);
 assert.equal(p.cross_application_statistics_enabled,false);
 assert.equal(p.original_windows_host_reboot_event_verified,false);
 assert.equal(p.new_live_probe_performed,false);
 assert.equal(p.external_call_performed,false);
 assert.equal(p.secret_values_exposed,false);
 assert.equal(p.customer_identifiers_exposed,false);
 assert.equal(counts,3);assert.equal(called,0);
 assert.ok(p.peers.every(r=>r.original_verified_local_acks===0 && r.held_original_events===0));
 const {DatabaseSync}=await import('node:sqlite');
 const sql=new DatabaseSync(':memory:');
 try {
  sql.exec(`
   CREATE TABLE dnd_withdrawal_outbox_728(event_id TEXT PRIMARY KEY,target_app TEXT);
   CREATE TABLE dnd_withdrawal_acks_728(event_id TEXT,peer_app TEXT,peer_signature_verified INTEGER,observed_live_response INTEGER);
   CREATE TABLE dnd_withdrawal_auto_acks_730 AS SELECT * FROM dnd_withdrawal_acks_728;
   INSERT INTO dnd_withdrawal_outbox_728 VALUES ('A','ai-data-platform'),('B','ai-data-platform'),('C','rosevear-ai-hub');
   INSERT INTO dnd_withdrawal_acks_728 VALUES ('A','ai-data-platform',1,1),('B','rosevear-ai-hub',1,1),('B','ai-data-platform',0,1);
   INSERT INTO dnd_withdrawal_auto_acks_730 VALUES ('A','ai-data-platform',1,1),('B','ai-data-platform',1,0),('C','rosevear-ai-hub',1,1);
  `);
  const centre=await import('../functions/api/admin/privacy-command-centre-733.js');
  const retry=await import('../functions/api/admin/privacy-retry-730.js');
  for(const handler of [centre.onRequestGet,centre.onRequestPost,retry.onRequestPost]){
   assert.equal((await handler({request:new Request(url),env:{},data:{}})).status,401);
  }
  sql.exec("CREATE TABLE dnd_privacy_sla_resolutions_733(event_id TEXT); INSERT INTO dnd_privacy_sla_resolutions_733 VALUES ('B'),('B')");
  const matrixDB={prepare(query){return {all:async()=>({results:sql.prepare(query).all()}),
    first:async()=>query.includes('witnesses')?{n:0}:null}}};
  const matrix=await (await centre.onRequestGet({request:new Request(url),env:{DB:matrixDB},data:admin})).json();
  const row=matrix.seven_application_matrix.find(p=>p.application==='ai-data-platform');
  assert.deepEqual([row.local_queued,row.local_signed_ack,row.approved_local_sla_resolutions],[2,1,1]);
  assert.equal(matrix.automatic_external_delivery,false);
  const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)}}}}};
  for(const route of [url,url.split('?')[0]]){
   const result=await (await onRequestGet({request:new Request(route),env:{DB},data:admin})).json();
   assert.deepEqual(result.peers.map(r=>[r.original_verified_local_acks,r.held_original_events]),[[1,1],[1,0],[0,0]]);
  }
  sql.exec('DROP TABLE dnd_withdrawal_auto_acks_730');
  const unavailable=await (await onRequestGet({request:new Request(url),env:{DB},data:admin})).json();
  assert.ok(unavailable.peers.every(r=>r.state==='HOLD_PEER_READ_FAILED' &&
    r.original_verified_local_acks===null && r.held_original_events===null && r.next_step==='RETRY_SOURCE_READ'));
  assert.equal(called,0);
 }finally{sql.close()}
 const raw=JSON.stringify(p);
 for(const forbidden of ['RESEND_API_KEY','DND728_PEER_AI_DATA_PLATFORM_HMAC_KEY_B64URL','password_hash']){
  assert.ok(!raw.includes(forbidden),forbidden);
 }
}finally{globalThis.fetch=originalFetch;}
const supplier=readFileSync(new URL('../public/js/admin-vendor-reviews.js',import.meta.url),'utf8');
const begin=supplier.indexOf('  function reviewVideo739(value) {');
const end=supplier.indexOf('  function mountVideo739(button) {');
assert.ok(begin>=0&&end>begin);
const resolver=new Function('text',supplier.slice(begin,end)+';return reviewVideo739;')(
 v=>String(v??'').trim());
assert.equal(resolver('https://www.youtube.com/watch?v=Abcdef12345').src,
 'https://www.youtube-nocookie.com/embed/Abcdef12345');
assert.equal(resolver('https://youtu.be/Abcdef12345').platform,'YouTube');
assert.equal(resolver('https://www.instagram.com/reel/C0exampleID/').platform,'Instagram');
assert.equal(resolver('https://www.facebook.com/watch/?v=123456789012').platform,'Facebook');
for(const bad of ['javascript:alert(1)','http://www.youtube.com/watch?v=Abcdef12345',
 'https://youtube.com.attacker.invalid/watch?v=Abcdef12345',
 'https://www.youtube.com:8080/watch?v=Abcdef12345',
 'https://www.instagram.com.evil.invalid/reel/C0exampleID/',
 'https://www.youtube.com/watch?v=../../etc',
 'https://www.facebook.com/watch/?v=not-an-id']){
 assert.equal(resolver(bad),null,bad);
}
assert.ok(supplier.includes('data-review-video')&&supplier.includes("frame.loading='lazy'")&&
 supplier.includes('allow-scripts allow-same-origin allow-presentation'));
const html=readFileSync(new URL('../admin/vendor-reviews/index.html',import.meta.url),'utf8');
assert.ok(html.includes('VEVOR Canada')&&html.includes('Special Tools &amp; Supplies'));
const peerHtml=readFileSync(new URL('../admin/it-integrations/index.html',import.meta.url),'utf8');
const peerJs=readFileSync(new URL('../public/js/admin-production-variable-audit-v406.js',import.meta.url),'utf8');
assert.ok(peerHtml.includes('peer739Refresh')&&peerHtml.includes('peer739Status'));
assert.ok(peerJs.includes('review=peer739')&&peerJs.includes('peer739Status'));
const securityHeaders=readFileSync(new URL('../_headers',import.meta.url),'utf8');
for(const domain of ['https://www.youtube-nocookie.com','https://www.instagram.com','https://www.facebook.com'])
 assert.ok(securityHeaders.includes(domain),'CSP must permit vetted video provider '+domain);
assert.ok(securityHeaders.includes("frame-ancestors 'none'")&&
 securityHeaders.includes("object-src 'none'"));
assert.ok(!securityHeaders.includes("frame-src *")&&!securityHeaders.includes("frame-src https:"));
console.log('BUILD739 PASS: three source-only Master HOLDs, verified Admin, no network/PII/secrets, gated supplier YouTube/Instagram/Facebook media');
