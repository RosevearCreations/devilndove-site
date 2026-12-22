import assert from 'node:assert/strict';
import {listDovlinPrivateJewellery} from '../functions/api/_lib/dovlinPrivateJewellery.mjs';
const records=[{project_id:1,asset_id:2,project_title:'Dovlin example jewellery',summary:'Test concept',filename:'ring_example.webp',object_key:'must-not-leak'}, {project_id:1,asset_id:2,project_title:'Dovlin example jewellery',summary:'Test concept',filename:'ring_example.webp'}, {project_id:0,asset_id:1}, {project_id:2,asset_id:3,project_title:'Other test',summary:'Fixture',filename:'necklace_fixture.webp'}];
const db={prepare(sql){
 for(const required of ["cwp.project_type='research'","LOWER(cwp.project_title) LIKE 'dovlin%jewellery%'","f.upload_status='uploaded'","f.privacy_state='private'","f.rights_status IN ('needs_review','internal_only')","ca.asset_status='active'","ca.rights_status IN ('needs_review','internal_only')","f.media_type='image'","LIMIT 200"])assert.ok(sql.includes(required),required);
 return {all:async()=>({results:records})};
}};
const out=await listDovlinPrivateJewellery(db);
assert.equal(out.length,2);assert.deepEqual(out[0].assets,[{asset_id:2,filename:'ring_example.webp'}]);
assert.equal(JSON.stringify(out).includes('must-not-leak'),false);
assert.deepEqual(await listDovlinPrivateJewellery({prepare:()=>({all:async()=>({results:[]})})}),[]);
console.log('PASS: bounded private CAIP jewellery catalogue; no object key exposure; fail-closed access predicates.');
