import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequestGet} from '../functions/api/admin/security-summary.js';
import {recoveryDescriptor} from '../functions/api/admin/_operationalRecovery.js';
import {evaluateShellRequest} from '../functions/api/_lib/ql336-owned-shell.mjs';
import {handleQl364SourceHealth} from '../functions/api/_lib/ql364-source-health.mjs';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const request=(cookie='')=>new Request('https://devilndove.com/api/admin/security-summary',{
  headers:cookie?{cookie:`dd_auth_token=${cookie}`}:{}});
function db({role='admin',active=1,expired=false,broken=false}={}){
  const writes=[];
  const account={user_id:42,session_user_id:42,session_id:9,email:'owner@example.test',
    display_name:'Owner',role,is_active:active,expires_at:'2099-01-01',
    password_hash:'NEVER_RETURN_THIS',session_token:'NEVER_RETURN_THIS'};
  return {
    writes,
    prepare(sql){
      if(/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i.test(sql))writes.push(sql);
      const columns=sql.includes('table_info(sessions)')
        ?['session_id','user_id','session_token','expires_at']
        :['user_id','email','display_name','role','is_active','password_hash'];
      return {
        bind(){return this},
        async all(){if(broken)throw Error('PRIVATE_DB_DIAGNOSTIC');return {results:columns.map(name=>({name}))}},
        async first(){
          if(broken)throw Error('PRIVATE_DB_DIAGNOSTIC');
          if(sql.includes('INNER JOIN users'))return expired?null:account;
          if(sql.includes('FROM users'))return {total_users:4,active_users:3,inactive_users:1,admin_users:1,active_admin_users:1};
          if(sql.includes('FROM sessions'))return {total_sessions:6,active_sessions:2,expired_sessions:4,expiring_soon_sessions:1,stale_expired_sessions:2};
          throw Error('Unrecognized read-only source query');
        }
      };
    }
  };
}

test('anonymous, worker, inactive and expired identities cannot inspect the Admin security summary',async()=>{
  for(const [cookie,fixture] of [['',{}],['worker',{role:'worker'}],['inactive',{active:0}],['expired',{expired:true}]]){
    const database=db(fixture);
    const response=await onRequestGet({request:request(cookie),env:{DD_DB:database}});
    assert.equal(response.status,401,cookie||'anonymous');
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
    assert.equal((await response.json()).ok,false);
    assert.equal(database.writes.length,0);
  }
});

test('active Admin reads bounded counts through DD_DB compatibility without exposing tokens or other users',async()=>{
  const database=db();
  const response=await onRequestGet({request:request('secret-token'),env:{DD_DB:database}});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.summary.active_admin_users,1);
  assert.equal(data.summary.stale_expired_sessions,2);
  assert.equal(data.security_readiness.tenant_isolation,'SOURCE_GATE_ONLY_FIELD_HOLD');
  assert.equal(data.security_readiness.backup_snapshot,'UNKNOWN_NO_ORIGINAL_RECEIPT');
  assert.equal(data.security_readiness.restore_witness,'HOLD_NO_INDEPENDENT_RESTORE');
  assert.equal(data.security_readiness.production_restore_executed,false);
  assert.equal(data.security_readiness.master_connection,'DISCONNECTED / HOLD');
  const encoded=JSON.stringify(data);
  for(const value of ['secret-token','NEVER_RETURN_THIS','PRIVATE_DB_DIAGNOSTIC'])assert.ok(!encoded.includes(value));
  assert.equal(database.writes.length,0);
});

test('missing binding and D1 error fail closed without leaking source diagnostics',async()=>{
  const noBinding=await onRequestGet({request:request('secret-token'),env:{}});
  assert.equal(noBinding.status,401);
  const broken=await onRequestGet({request:request('secret-token'),env:{DB:db({broken:true})}});
  assert.equal(broken.status,503);
  assert.equal((await broken.text()).includes('PRIVATE_DB_DIAGNOSTIC'),false);
  assert.equal(broken.headers.get('Cache-Control'),'private, no-store');
});

test('source shell rejects child impersonation, cross-method calls and unsigned private TEST',async()=>{
  const url='https://devilndove.com/api/integration/v1/shell/health';
  assert.deepEqual(evaluateShellRequest(new Request(url,{headers:{'x-child-id':'other-tenant'}})),{status:403,code:'DENY_CHILD_IDENTITY_AS_SHELL'});
  assert.equal(evaluateShellRequest(new Request(url,{method:'POST'})).status,405);
  assert.equal(evaluateShellRequest(new Request(url)).status,503);
  const unsigned=await handleQl364SourceHealth({request:new Request(url),sourceId:'devilndove',repository:'devilndove-site'});
  assert.equal(unsigned.status,503);
  const data=await unsigned.json();
  assert.equal(data.connected,false);
  assert.equal(data.customerDataAllowed,false);
  assert.equal(data.deviceActions,false);
});

test('recovery HEAD target rejects remote hosts and credential-bearing URLs',()=>{
  const descriptor=url=>recoveryDescriptor({details_json:JSON.stringify({public_url:url})});
  assert.equal(descriptor('https://assets.devilndove.com/sample.webp').kind,'https_head');
  for(const url of [
    'http://devilndove.com/private',
    'https://evil.example/private',
    'https://owner:password@devilndove.com/asset',
    'https://devilndove.com/asset?secret=token',
    'https://devilndove.com/asset#private',
    'https://devilndove.com:8443/asset'
  ]) assert.equal(descriptor(url).available,false,url);
});

test('the owner-facing security card exposes honest HOLD states without an unsafe restore button',()=>{
  const client=source('public/js/admin-security-summary.js');
  const handler=source('functions/api/admin/security-summary.js');
  assert.match(client,/security664Readiness/);
  assert.match(client,/readiness\.restore_witness/);
  assert.match(client,/successful security summary is not proof/i);
  assert.match(handler,/CODE_AND_CURRENT_ADMIN_COUNTS_NOT_FIELD_ACCEPTANCE/);
  assert.doesNotMatch(handler,/INSERT INTO|UPDATE users|DELETE FROM|DROP TABLE|ALTER TABLE/);
  assert.doesNotMatch(client,/method:\s*['"](?:POST|PUT|DELETE)['"]/);
});

test('release gate and owner guide require independent backup and privacy verification',()=>{
  const workflow=source('.github/workflows/current-application-quality.yml');
  const guide=source('docs/operations/RELEASE_467_BUILD_664_SECURITY_PRIVACY_RECOVERY_OWNER_GUIDE.md');
  assert.match(workflow,/release467_build664_security_privacy_tenant_recovery\.test\.mjs/);
  for(const value of ['NO_WITNESSED_RESTORE','HOLD','D1','R2','role','tenant','redact','recovery','Production GREEN'])
    assert.ok(guide.toLowerCase().includes(value.toLowerCase()),value);
});

import {resolveSessionUser} from '../functions/api/_lib/accountAuthCompat.js';
import {DatabaseSync} from 'node:sqlite';
test('811 real session SQL denies absent expiry/active authority, ISO expired and ambiguous accounts',async()=>{
 const d=new DatabaseSync(':memory:');
 try{
  d.exec("CREATE TABLE users(user_id INTEGER PRIMARY KEY,role TEXT,is_active INTEGER); CREATE TABLE sessions(session_id INTEGER,user_id INTEGER,session_token TEXT,token TEXT,expires_at TEXT); INSERT INTO users VALUES(1,'admin',1),(2,'admin',1),(3,'worker',1),(4,'admin',0);");
  const adapter={prepare(sql){const q=d.prepare(sql);let args=[];return {bind(...values){args=values;return this},async all(){return {results:q.all(...args)}},async first(){return q.get(...args)||null}}}};
  const insert=d.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)');
  const future=new Date(Date.now()+3600000).toISOString(),past=new Date(Date.now()-60000).toISOString();
  insert.run(1,1,'valid',null,future);insert.run(2,1,'expired',null,past);insert.run(3,1,'ambiguous',null,future);insert.run(4,2,null,'ambiguous',future);insert.run(5,3,'worker',null,future);insert.run(6,4,'inactive',null,future);
  const resolve=token=>resolveSessionUser(request(token),adapter,{requireAdmin:true});
  assert.equal((await resolve('valid')).user_id,1);
  for(const token of ['expired','ambiguous','worker','inactive','missing'])assert.equal(await resolve(token),null,token);
  d.exec('ALTER TABLE sessions DROP COLUMN expires_at');assert.equal(await resolve('valid'),null);
  d.exec('ALTER TABLE sessions ADD COLUMN expires_at TEXT; ALTER TABLE users DROP COLUMN is_active');assert.equal(await resolve('valid'),null);
 }finally{d.close()}
});
test('811 private workshop views and signing endpoints reject unauthenticated reads',async()=>{
 const {onRequestGet:capacity}=await import('../functions/api/admin/project-capacity-planner.js');
 const {onRequestGet:summary}=await import('../functions/api/admin/system-operations-analytics.js');
 for(const [handler,url] of [[capacity,'/api/admin/project-capacity-planner'],[summary,'/api/admin/system-operations-analytics?review=signed-workshop-summary']]){
  const result=await handler({request:new Request('https://devilndove.com'+url),env:{}});
  assert.equal(result.status,401);assert.equal(result.headers.get('Cache-Control'),'private, no-store');assert.match(result.headers.get('X-Robots-Tag'),/noindex/);
 }
});
test('811 workshop focus, scroll regions and stale-session clearing source contracts',()=>{
 const html=source('admin/project-capacity-planner/index.html'),js=source('public/js/admin-project-capacity-planner.js');
 assert.match(html,/href="#capacityMain"/);assert.match(html,/id="capacityMain" tabindex="-1"/);assert.match(html,/id="capacityStatus" role="status"/);assert.match(html,/focus-visible/);assert.match(html,/min-height:44px/);
 for(const value of ['AbortController','dd:auth-changed','pagehide','pageshow','clearPrivate','root.replaceChildren()','aria-busy','node.tabIndex=0','aria-label','th.scope','current!==epoch'])assert.ok(js.includes(value),value);
});

test('814 actual workshop admin, member and session-info SQL agree on ambiguous and expired identity',async()=>{
 const {getAdminUserFromRequest}=await import('../functions/api/_lib/adminAudit.js');
 const {onRequestGet:passport}=await import('../functions/api/member/creation-passport.js');
 const {onRequestGet:sessionInfo}=await import('../functions/api/auth/session-info.js');
 const d=new DatabaseSync(':memory:');
 try{
 d.exec("CREATE TABLE users(user_id INTEGER PRIMARY KEY,email TEXT,display_name TEXT,role TEXT,is_active INTEGER,created_at TEXT,updated_at TEXT);CREATE TABLE sessions(session_id INTEGER,user_id INTEGER,session_token TEXT,token TEXT,expires_at TEXT,created_at TEXT);INSERT INTO users VALUES(1,'a@example.test','Admin','admin',1,NULL,NULL),(2,'b@example.test','Member','member',1,NULL,NULL),(3,'c@example.test','Inactive','admin',0,NULL,NULL);");
 const adapter={prepare(sql){const q=d.prepare(sql);let args=[];return {bind(...v){args=v;return this},async first(){return q.get(...args)||null},async all(){return {results:q.all(...args)}}}}};
 const insert=d.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,NULL)');
 const future=new Date(Date.now()+3600000).toISOString(),past=new Date(Date.now()-60000).toISOString();
 insert.run(1,1,'admin-valid',null,future);insert.run(2,1,'expired',null,past);insert.run(3,1,'collision',null,future);insert.run(4,2,null,'collision',future);insert.run(5,2,'member-valid',null,future);insert.run(6,3,'inactive',null,future);
 const req=token=>new Request('https://devilndove.com/api/auth/session-info',{headers:{Authorization:'Bearer '+token}});
 const env={DB:adapter};
 assert.equal((await getAdminUserFromRequest(req('admin-valid'),env)).user_id,1);
 for(const token of ['expired','collision','member-valid','inactive'])assert.equal(await getAdminUserFromRequest(req(token),env),null,token);
 for(const token of ['expired','collision']){assert.equal((await passport({request:req(token),env})).status,401,token);assert.equal((await sessionInfo({request:req(token),env})).status,401,token);}
 for(const token of ['admin-valid','member-valid']){const res=await sessionInfo({request:req(token),env});assert.equal(res.status,200);assert.equal(res.headers.get('Cache-Control'),'private, no-store');assert.ok(!(await res.text()).includes(token));}
 d.exec("DELETE FROM sessions WHERE session_id=1");assert.equal((await sessionInfo({request:req('admin-valid'),env})).status,401);
 }finally{d.close()}
});
