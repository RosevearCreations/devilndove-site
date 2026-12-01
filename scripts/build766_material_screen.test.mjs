import assert from 'node:assert/strict';
import {screenRepeatMaterials} from '../functions/api/admin/project-bom.js';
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
