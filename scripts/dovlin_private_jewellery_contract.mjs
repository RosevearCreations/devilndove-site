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
assert.deepEqual(group.rings.map(r=>r.id),Array.from({length:8},(_,i)=>'DD-R00'+(i+1)));
assert.equal(new Set(group.rings.map(r=>r.name)).size,8);
assert.deepEqual(group.rings.map(r=>r.size),[10,10,8,8,10,10,8,8]);
assert.deepEqual(group.rings.slice(0,4).map(r=>r.index),[0,1,2,3]);
assert.deepEqual(group.rings.slice(4).map(r=>r.original),[57,55,54,56]);
assert.deepEqual((await list(ringRows.slice(1))).rings,group.rings.slice(4));
assert.deepEqual((await list(ringRows.filter(r=>r.asset_id!==55))).rings,group.rings.filter(r=>r.id!=='DD-R006'));
assert.deepEqual((await list([ringRows[0]])).rings,group.rings.slice(0,4));
const sourceDB={prepare:()=>({bind:()=>({first:async()=>({...img,filename:'ring_collection_v2.webp'})})})};
assert.ok(await findPrivateDovlinMateImage(sourceDB,38,251));
assert.equal(await findPrivateDovlinMateImage(sourceDB,39,251),null);
assert.equal(await findPrivateDovlinMateImage(sourceDB,38,252),null);
console.log('PASS: eight independent cards, missing artwork, scoped private ring access.');
