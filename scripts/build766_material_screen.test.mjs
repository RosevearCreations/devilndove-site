import assert from 'node:assert/strict';
import {screenRepeatMaterials,repeatRecipeReferences,repeatRecipesSql} from '../functions/api/admin/project-bom.js';
const line={site_item_inventory_id:1,item_name:'Fixture resin',planned_usage_quantity:200,usage_units_per_stock_unit_snapshot:1000,usage_units_per_stock_unit:1000,on_hand_quantity:1,reserved_quantity:0.5,is_active:1,source_type:'supply',stock_unit_label:'bottle',stock_unit_label_snapshot:'bottle',usage_unit_label:'gram',usage_unit_label_snapshot:'gram'};
assert.equal(screenRepeatMaterials([line,line]).state,'materials_available');
assert.equal(screenRepeatMaterials([line,line,line]).state,'shortage');
assert.ok(Math.abs(screenRepeatMaterials([line,line,line]).items[0].shortage-.1)<1e-8);
for(const patch of [{on_hand_quantity:null},{reserved_quantity:null},{usage_units_per_stock_unit:500},{inventory_purchase_lot_id:8},{is_active:0},{source_type:'tool'},{stock_unit_label:'kg'}])assert.equal(screenRepeatMaterials([{...line,...patch}]).state,'unknown');
assert.equal(screenRepeatMaterials([]).state,'unknown');
assert.equal(screenRepeatMaterials(Array(151).fill(line)).state,'unknown');
console.log('Build 766 material-only screening contract PASS; not equipment readiness or live inventory certification.');


import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
// Exercise the real Creative Process client with isolated fixture DOM and API.
const projects=[
 {creative_work_project_id:1,project_title:'Research <trial>',privacy_status:'internal',project_type:'research',project_status:'idea'},
 {creative_work_project_id:2,project_title:'Folly test',privacy_status:'internal',story_kind:'workshop_folly',project_status:'active'},
 {creative_work_project_id:3,project_title:'Public trial',privacy_status:'public_candidate',story_kind:'experiment',project_status:'active'},
 {creative_work_project_id:4,project_title:'Archived trial',privacy_status:'internal',project_type:'research',project_status:'archived'},
 {creative_work_project_id:5,project_title:'Store project',privacy_status:'internal',project_type:'maker_project',project_status:'active'}
];
const elements={creativeProcessMount:{innerHTML:''},cpMessage:{},cpWorkshopList:{innerHTML:''},cpWorkshopScope:{value:'all'},cpStartExperiment:{addEventListener(_,fn){this.click=fn;}},newProjectType:{value:'maker_project'},newProjectTitle:{value:'Unfinished draft',focus(){this.focused=true;}},newProjectSummary:{value:'Draft notes'}};
let boot,requests=0;
const DDAuth={apiFetch:async()=>{requests++;return {ok:true};},readApiJson:async()=>({ok:true,projects,detail:null})};
const document={addEventListener(event,fn){if(event==='DOMContentLoaded')boot=fn;},getElementById:id=>elements[id]||null,querySelectorAll:()=>[]};
runInNewContext(readFileSync(new URL('../public/js/admin-creative-process.js',import.meta.url),'utf8'),{document,window:{DDAuth},DDAuth});
boot();
await new Promise(resolve=>setImmediate(resolve));
assert.match(elements.creativeProcessMount.innerHTML,/Store project/);
elements.cpWorkshopScope.value='experiments';elements.cpWorkshopScope.onchange();
assert.match(elements.cpWorkshopList.innerHTML,/Research &lt;trial&gt;/);
assert.match(elements.cpWorkshopList.innerHTML,/Folly test/);
assert.doesNotMatch(elements.cpWorkshopList.innerHTML,/Public trial|Archived trial|Store project/);
assert.equal(elements.newProjectTitle.value,'Unfinished draft');
assert.equal(elements.newProjectSummary.value,'Draft notes');
elements.cpStartExperiment.click();
assert.equal(elements.newProjectType.value,'research');
assert.equal(elements.newProjectTitle.focused,true);
assert.equal(requests,1,'View filter and preparation must not submit or mutate a project');
elements.cpWorkshopScope.value='all';elements.cpWorkshopScope.onchange();
assert.match(elements.cpWorkshopList.innerHTML,/Store project/);
console.log('Build 767 actual-client fixture: private experiment filtering, draft preservation, escaped title and no automatic write PASS');


 // Build 768: exercise the actual camera functions with controlled asynchronous browser substitutes.
 {
  const source=readFileSync(new URL('../public/js/admin-inventory-receiving.js',import.meta.url),'utf8');
  const begin=source.indexOf('  function stopCamera() {'),end=source.indexOf('\n  renderShell();',begin);
  assert.ok(begin>=0&&end>begin);
  const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
  const requests=[],detections=[],frames=new Map(),messages=[],lookups=[];
  let nextFrame=0;
  const state={cameraFrame:0,cameraEpoch:0,cameraStream:null,busy:false};
  const video={srcObject:null,play:async()=>{}},wrap={hidden:true},code={value:'manual-code'};
  const elements={inventoryReceiveCameraWrap:wrap,inventoryReceiveCameraVideo:video,inventoryReceiveCode:code};
  const stream=()=>({stopped:false,getTracks(){return [{stop:()=>{this.stopped=true;}}];}});
  class Detector{static async getSupportedFormats(){return ['code_128'];}detect(){const d=deferred();detections.push(d);return d.promise;}}
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const {startCamera,stopCamera}=runInNewContext(source.slice(begin,end)+'\n;({startCamera,stopCamera})',{
   state,window:{BarcodeDetector:Detector},navigator:{mediaDevices:{getUserMedia(){const d=deferred();requests.push(d);return d.promise;}}},
   document:{getElementById:id=>elements[id]},requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame;},
   cancelAnimationFrame:id=>frames.delete(id),setMessage:m=>messages.push(m),lookupCode:async()=>{lookups.push(code.value);}
  });
  // A late permission grant must release only its own camera, never a new session.
  const first=startCamera();await flush();assert.equal(requests.length,1);
  stopCamera();const second=startCamera();await flush();assert.equal(requests.length,2);
  const fresh=stream(),old=stream();requests[1].resolve(fresh);await second;
  requests[0].resolve(old);await first;
  assert.equal(old.stopped,true);assert.equal(fresh.stopped,false);assert.equal(video.srcObject,fresh);
  // Detection returned after Stop cannot overwrite manual entry or schedule a new frame.
  const detect=frames.get(state.cameraFrame);frames.delete(state.cameraFrame);const pending=detect();
  stopCamera();detections[0].resolve([{rawValue:'stale-code'}]);await pending;
  assert.equal(code.value,'manual-code');assert.equal(lookups.length,0);assert.equal(frames.size,0);
  // A late failure in the old session cannot shut down a newer session.
  const third=startCamera();await flush();const s3=stream();requests[2].resolve(s3);await third;
  const d3=frames.get(state.cameraFrame);frames.delete(state.cameraFrame);const p3=d3();
  const fourth=startCamera();await flush();const s4=stream();requests[3].resolve(s4);await fourth;
  detections[1].reject(Error('old detector error'));await p3;
  assert.equal(s4.stopped,false);assert.equal(video.srcObject,s4);assert.equal(frames.size,1);
  // Current-session successful scan still resolves the code.
  const d4=frames.get(state.cameraFrame);frames.delete(state.cameraFrame);const p4=d4();
  detections[2].resolve([{rawValue:'fresh-code'}]);await p4;
  assert.equal(code.value,'fresh-code');assert.deepEqual(lookups,['fresh-code']);assert.equal(s4.stopped,true);
  assert.equal(frames.size,0);
  console.log('Build 768 actual camera functions: stale permission, detection, failure and fresh scan fixture PASS');
 }

// Build 803: exact version identity, bounded per-project reference selection, and source query guard.
{
 const v={project_id:14,entry_id:2,recipe_version_id:31,version_number:3,title:'Observed resin test',observed_result:'One successful trial',failure_notes:'One failed trial',confidence_status:'single_observation',generalization_status:'worked_once'};
 const result=repeatRecipeReferences(14,[v,{...v,project_id:15},{...v,recipe_version_id:0}]);
 assert.equal(result.recipes.length,1);assert.equal(result.recipes[0].recipe_version_id,31);
 assert.equal(result.recipes[0].generalization_status,'worked_once');
 assert.equal(result.recipes[0].failure_notes,'One failed trial');
 assert.equal(repeatRecipeReferences(99,[v]).recipes.length,0);
 assert.equal(repeatRecipeReferences(14,Array.from({length:6},(_,i)=>({...v,recipe_version_id:i+1}))).recipes_truncated,true);
 const sql=repeatRecipesSql([14,15]);assert.match(sql,/IN \(\?,\?\)/);assert.match(sql,/recipe_state='approved'/);assert.match(sql,/review_status='reviewed'/);assert.match(sql,/MAX\(n.version_number\)/);assert.match(sql,/s.review_status='approved'/);
 const client=readFileSync(new URL('../public/js/admin-project-bom.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../admin/project-bom/index.html',import.meta.url),'utf8');
 assert.match(html,/bomRepeatRefresh/);assert.match(html,/bomRepeatResults/);assert.match(html,/467b803/);
 const begin=client.indexOf(' const repeatPreview=async()=>'),end=client.indexOf(' const init=async()=>',begin);
 const segment=client.slice(begin,end);
 assert.ok(begin>=0&&end>begin);assert.match(segment,/discovery=repeat/);assert.match(segment,/note.value=next/);
 assert.doesNotMatch(segment,/method:\s*['"]POST|send\(/);assert.match(segment,/No stock or recipe was changed/);
 console.log('Build 803: reviewed exact-version reference, source boundary, bounded candidates and explicit unsaved draft handoff PASS');
}
