import assert from 'node:assert/strict';
import {makeCareTransferToken,hashCareTransferToken,publicPassport,transferEligible} from '../functions/api/_lib/creationPassport764.mjs';
const fixture={published:true,quality_decision:'approved_for_sale',physical_verified:true,serial_code:'TEST-764-001',public_title:'Test pendant',public_edition:'One of one',public_finish:'Silver',public_care:'Polish gently',email:'private@example.invalid',invoice_id:12,address:'Private',commission_notes:'Private'};
assert.deepEqual(Object.keys(publicPassport(fixture)).sort(),['care','edition','finish','serial_code','title']);
for(const patch of [{published:false},{physical_verified:false},{quality_decision:'hold'},{serial_code:''}])assert.equal(publicPassport({...fixture,...patch}),null);
const a=makeCareTransferToken(),b=makeCareTransferToken();
assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,b);
const h=await hashCareTransferToken(a);assert.match(h,/^[a-f0-9]{64}$/);assert.notEqual(h,a);assert.equal(await hashCareTransferToken(a),h);await assert.rejects(hashCareTransferToken('invalid'));
const eligible={revoked:false,consumed:false,expires_ms:2000,owner_version:1};
assert.equal(transferEligible(eligible,1000),true);
for(const patch of [{revoked:true},{consumed:true},{expires_ms:1000},{owner_version:0}])assert.equal(transferEligible({...eligible,...patch},1000),false);
console.log('Build 764 foundation contract PASS; no persistent transfer, QR, UI or live repair certification.');

// Build 804: real member endpoint refuses missing consent before any write.
import {onRequestPost} from '../functions/api/member/creation-passport.js';
import {readFileSync} from 'node:fs';
let writes=0;
const db={prepare(sql){return {bind(){return this;},async first(){if(sql.includes('FROM sessions'))return {user_id:10};throw Error('Unexpected read');},async run(){writes++;return {meta:{changes:1}};}};}};
const post=(body,origin='https://devilndove.com')=>onRequestPost({env:{DB:db},request:new Request('https://devilndove.com/api/member/creation-passport',{method:'POST',headers:{Authorization:'Bearer fixture-session',Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)})});
for(const action of ['offer','accept']){
 const response=await post({action,passport_id:1,owner_version:2,recipient_reference:20,token:a});
 assert.equal(response.status,400);assert.match((await response.json()).error,/consent/i);
}
assert.equal((await post({action:'revoke',passport_id:1,owner_version:2})).status,400);
assert.equal((await post({action:'offer',passport_id:1,owner_version:2,recipient_reference:20,transfer_consent:true},'https://other.invalid')).status,403);
assert.equal((await post({action:'accept',passport_id:1,owner_version:2,token:'invalid',transfer_consent:true})).status,400);
assert.equal((await post({action:'offer',passport_id:1,owner_version:2,recipient_reference:10,transfer_consent:true})).status,400);
const anonymous=await onRequestPost({env:{DB:db},request:new Request('https://devilndove.com/api/member/creation-passport',{method:'POST',headers:{Origin:'https://devilndove.com'},body:'{}'})});
assert.equal(anonymous.status,401);
assert.equal(writes,0);
const response=await post({action:'offer',passport_id:1,owner_version:2,recipient_reference:20,transfer_consent:true});
assert.equal(response.status,200);assert.equal(writes,1);
assert.match((await response.json()).transfer_token,/^[a-f0-9]{64}$/);
assert.match(response.headers.get('Cache-Control'),/no-store/);
const client=readFileSync(new URL('../public/js/members.js',import.meta.url),'utf8');
assert.match(client,/tokenBox.readOnly = true/);assert.match(client,/field\(secret, "Private one-use token", "password"\)/);
assert.match(client,/transfer_consent:true/);assert.match(client,/expected_offer_expires_ms:item.pending_offer_expires_ms/);
assert.doesNotMatch(client,/status.textContent[^;]*result.transfer_token/);
console.log('Build 804 consent, private one-use token presentation and no-write refusals PASS');
