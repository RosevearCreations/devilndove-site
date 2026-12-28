import assert from 'node:assert/strict';
import {listDovlinPrivateJewellery,findPrivateDovlinMateImage} from '../functions/api/_lib/dovlinSource744.mjs';
const records=[{project_id:1,asset_id:2,project_title:'Dovlin example jewellery',summary:'Test concept',filename:'ring_example.webp',object_key:'must-not-leak'}, {project_id:1,asset_id:2,project_title:'Dovlin example jewellery',summary:'Test concept',filename:'ring_example.webp'}, {project_id:0,asset_id:1}, {project_id:2,asset_id:3,project_title:'Other test',summary:'Fixture',filename:'necklace_fixture.webp'}];
const db={prepare(sql){
 for(const required of ["cwp.project_type='research'","LOWER(cwp.project_title) LIKE 'dovlin%jewellery%'","f.upload_status='uploaded'","f.privacy_state='private'","f.rights_status IN ('needs_review','internal_only')","ca.asset_status='active'","ca.rights_status IN ('needs_review','internal_only')","f.media_type='image'","LIMIT 400"])assert.ok(sql.includes(required),required);
 return {all:async()=>({results:records})};
}};
const out=await listDovlinPrivateJewellery(db);
assert.equal(out.length,2);assert.deepEqual(out[0].assets,[{asset_id:2,filename:'ring_example.webp'}]);
assert.equal(JSON.stringify(out).includes('must-not-leak'),false);
assert.deepEqual(await listDovlinPrivateJewellery({prepare:()=>({all:async()=>({results:[]})})}),[]);
console.log('PASS: bounded private CAIP jewellery catalogue; no object key exposure; fail-closed access predicates.');

const img={filename:'03_Burgundy_Shadow_Portrait.webp',object_key:'private/test-object.webp',mime_type:'image/webp'};
const imageDB={prepare(sql){
 for(const required of ["f.upload_status='uploaded'","f.privacy_state='private'","cwp.project_type='research'","f.storage_provider='r2_private_caip'","f.bucket_alias='CAIP_PRIVATE_MEDIA_BUCKET'","f.mime_type='image/webp'","cp.creative_project_id=?","f.creative_asset_id=?"])assert.ok(sql.includes(required),required);
 return {bind(...args){assert.deepEqual(args,[39,55]);return {first:async()=>img};}};
}};
assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),img);
assert.equal(await findPrivateDovlinMateImage(imageDB,0,55),null);
img.filename='03_Midnight_Eclipse_Portrait.webp';
assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),null);
img.filename='03_Burgundy_Shadow_Random.webp';
assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),null);
img.filename='04_Midnight_Eclipse_MDF_Keychain.webp';
assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),img);
console.log('PASS: scoped authenticated image identity rejects mismatched numbers, arbitrary types, and invalid identifiers.');
for(const kind of ['Mug','Sweatshirt','Hoodie','Hat','Sticker','Decal','Poster','Earrings','Necklace','Ring','Charm','Patch']){
 img.filename='07_Frost_Dove_'+kind+'.webp';
 assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),img);
 img.filename='08_Frost_Dove_'+kind+'.webp';
 assert.equal(await findPrivateDovlinMateImage(imageDB,39,55),null);
}

const ringRows=[[251,'ring_collection_v2'],[54,'ring_red_heart'],[55,'ring_red_wings'],[56,'ring_gold_dove'],[57,'ring_wing_of_night']].map(([asset_id,f])=>({project_id:38,asset_id,filename:f+'.webp'}));
const list=async rows=>(await listDovlinPrivateJewellery({prepare:()=>({all:async()=>({results:rows})})}))[0];
const group=await list(ringRows);
assert.deepEqual(group.rings.map(r=>[r.id,r.size,r.original,r.index]),[['DD-R001',10,57,0],['DD-R002',10,55,1],['DD-R003',8,54,2],['DD-R004',8,56,3]]);
assert.equal(group.rings[0].name,'Wing of Night');
assert.equal((await list(ringRows.slice(1))).rings,undefined);
assert.equal((await list(ringRows.filter(r=>r.asset_id!==55))).rings[1].index,2);
const sourceDB={prepare:()=>({bind:()=>({first:async()=>({...img,filename:'ring_collection_v2.webp'})})})};
assert.ok(await findPrivateDovlinMateImage(sourceDB,38,251));
assert.equal(await findPrivateDovlinMateImage(sourceDB,39,251),null);
assert.equal(await findPrivateDovlinMateImage(sourceDB,38,252),null);
console.log('PASS: version pairing, missing artwork, scoped private ring access.');
