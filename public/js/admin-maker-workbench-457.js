/* Build 457 — one bounded, authenticated GET per page; no task, inventory, provider or approval writes. */
import {MAKER_LINKS,MAKER_PHASES,TRIAL_SCENARIOS,nextMakerAction,projectId,workbenchUrl,resumePoint,resumeQuery} from './maker-workbench-policy-457.mjs?v=802';

const byId=id=>document.getElementById(id);
const projectSelect=byId('mwProject'),focusSelect=byId('mwFocus'),trialSelect=byId('mwTrial');
const status=byId('mwStatus'),next=byId('mwNext'),previous=byId('mwPrevious'),refresh=byId('mwRefresh');
let currentPage={projects:[],has_more:false,next_cursor:null,total_active_projects:0},cursor=0,older=[],selected=null,busy=false,exactMode=false,exactId=0;

const option=(value,label)=>new Option(String(label),String(value));
function say(message,error=false){status.textContent=message;status.className='mw-status'+(error?' mw-error':'');}
function selectedId(){return projectId(projectSelect.value);}
function selectedRoute(){return currentPage.projects.find(p=>projectId(p.creative_work_project_id)===selectedId())||null;}
function evidenceList(route){
 const ul=byId('mwEvidence');ul.replaceChildren();
 if(!route){const li=document.createElement('li');li.textContent='No project selected; no evidence counted.';ul.append(li);return;}
 for(const [name,value] of [
  ['Linked CAIP workspaces',route.caip_workspaces],['Active process events',route.active_events],
  ['Selected evidence rows',route.selected_evidence_rows],['Maker Story profiles',route.maker_story_profiles]
 ]){const li=document.createElement('li'),strong=document.createElement('strong');strong.textContent=String(Number(value||0));li.append(strong,document.createTextNode(' · '+name));ul.append(li);}
}
function paint(){
 const route=selectedRoute(),id=selectedId(),focus=focusSelect.value,trial=trialSelect.value;
 const recommended=nextMakerAction(route,focus);
 byId('mwSuggestion').textContent=recommended.title;
 byId('mwSuggestionDetail').textContent=recommended.explanation;
 const target=MAKER_LINKS.find(x=>x.key===recommended.key)||MAKER_LINKS[0];
 const suggested=byId('mwSuggestedLink');suggested.href=workbenchUrl(target,id,trial);suggested.textContent='Open '+target.title;
 evidenceList(route);
 byId('mwSaveSession').disabled=!route||busy;
 byId('mwReturnList').hidden=!exactMode;
 byId('mwWorkspaces').setAttribute('aria-label','Available original workshop workspaces');
 const cards=byId('mwWorkspaces'),active=document.activeElement,activeKey=cards.contains(active)?active.closest('[data-workspace-key]')?.dataset.workspaceKey:null;
 const activeTag=active?.tagName;cards.replaceChildren();
 for(const item of MAKER_LINKS){
  const card=document.createElement('article');card.className='mw-card';card.dataset.workspaceKey=item.key;card.dataset.current=String(item.phase===focus||focus==='overview'&&item.key===recommended.key);
  const title=document.createElement('h3');title.textContent=item.title;
  const description=document.createElement('p');description.textContent=item.description;
  const link=document.createElement('a');link.href=workbenchUrl(item,id,trial);link.textContent='Open '+item.title;
  const details=document.createElement('details'),summary=document.createElement('summary'),help=document.createElement('p');
  summary.textContent='ⓘ How this step works';help.textContent=item.help;
  details.append(summary,help);card.append(title,description,link,details);cards.append(card);
 }
 updateFocusStatus();
 if(activeKey){const replacement=Array.from(cards.children).find(x=>x.dataset.workspaceKey===activeKey);if(replacement&&!(byId('mwFlexible').checked&&replacement.dataset.current==='false'))replacement.querySelector(activeTag==='SUMMARY'?'summary':'a')?.focus();else focusSelect.focus();}
}
async function loadPage(targetCursor=cursor,keepSelection=0,exact=0){
 if(busy)return false;busy=true;refresh.disabled=true;next.disabled=true;previous.disabled=true;projectSelect.disabled=true;byId('mwSaveSession').disabled=true;byId('mwReturnList').disabled=true;
 byId('mwStatus').setAttribute('aria-busy','true');
 say('Refreshing read-only Creative Project routes…');
 try{
  const query=new URLSearchParams({cursor:String(exact?0:targetCursor),limit:'25'});if(exact)query.set('project_id',String(exact));
  const url='/api/admin/project-workflow-routing?'+query;
  const response=await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  const data=await response.json().catch(()=>({error:'Invalid response'}));
  if(!response.ok||!data.ok||!Array.isArray(data.projects))throw Error(data.error||'Authenticated Creative Project list unavailable.');
  if(exact&&(data.exact_project!==exact||data.projects.length!==1||projectId(data.projects[0].creative_work_project_id)!==exact))throw Error('Exact saved project not confirmed');
  currentPage=data;cursor=targetCursor;exactMode=Boolean(exact);exactId=exact;
  projectSelect.replaceChildren(option('','Choose an existing Creative Project'),...data.projects.map(p=>option(p.creative_work_project_id,`#${p.creative_work_project_id} · ${p.project_title} (${p.project_status})`)));
  if(keepSelection&&data.projects.some(p=>projectId(p.creative_work_project_id)===keepSelection))projectSelect.value=String(keepSelection);
  selected=selectedRoute();
  byId('mwPage').textContent=exactMode?'Exact saved project · choose Browse projects to return to the list':`Page ${older.length+1} · ${data.projects.length} shown of ${data.total_active_projects} active projects`;
  say(exactMode?'Saved project reopened from current authorized evidence.':data.projects.length?'Choose a real Creative Project, then a workshop phase.':'No projects on this page. Create original records in Creative Process.');
  paint();return true;
 }catch(error){
  if(exact){currentPage={projects:[],has_more:false};exactMode=true;exactId=exact;projectSelect.replaceChildren(option('','Saved project unavailable'));paint();}
  say('HOLD — '+error.message+'. Try Admin sign-in or refresh; no record was changed.',true);
  return false;
 }finally{busy=false;refresh.disabled=false;projectSelect.disabled=false;byId('mwReturnList').disabled=false;byId('mwSaveSession').disabled=!selectedRoute();next.disabled=exactMode||!currentPage.has_more;previous.disabled=exactMode||!older.length;byId('mwStatus').removeAttribute('aria-busy');}
}
for(const stage of MAKER_PHASES.slice(1))focusSelect.add(option(stage.key,stage.label));
projectSelect.addEventListener('change',()=>{selected=selectedRoute();paint();});
focusSelect.addEventListener('change',paint);trialSelect.addEventListener('change',paint);
refresh.addEventListener('click',()=>{const exact=exactMode?exactId:0;loadPage(cursor,selectedId()||exact,exact);});
byId('mwReturnList').addEventListener('click',async()=>{older=[];if(await loadPage(0))projectSelect.focus();});
next.addEventListener('click',async()=>{
 if(!currentPage.has_more||!projectId(currentPage.next_cursor))return;
 const last=cursor,history=older.slice();older.push(last);
 if(!await loadPage(projectId(currentPage.next_cursor)))older=history;
 previous.disabled=!older.length;
});
previous.addEventListener('click',async()=>{
 if(!older.length)return;
 const history=older.slice(),prior=older.pop();
 if(!await loadPage(prior))older=history;
 previous.disabled=!older.length;
});

// An explicit project URL opens only its current authorized record, even on older pages.
const params=new URLSearchParams(location.search),initialProject=projectId(params.get('project_id'));
const point=resumePoint(params);focusSelect.value=point.phase;byId('mwFlexible').checked=point.flexible;
if(TRIAL_SCENARIOS.includes(params.get('scenario')))trialSelect.value=params.get('scenario');

const resume=byId('mwResumeLink'),resumeStatus=byId('mwResumeStatus');
function showResume(){
 const p=new URLSearchParams(location.search),id=projectId(p.get('project_id'));
 resume.hidden=true;resume.removeAttribute('href');resumeStatus.textContent='No saved resume point in this tab.';
 if(p.get('mw_resume')==='1'&&id){const q=resumeQuery(id,resumePoint(p).phase,resumePoint(p).flexible);resume.href=location.pathname+'?'+q;resume.hidden=false;resumeStatus.textContent='Saved project #'+id+'. Reopening checks current authorized evidence; no unsaved work or equipment state is saved.';}
}
byId('mwSaveSession').addEventListener('click',()=>{
 const id=selectedId();if(!id)return;
 const p=resumeQuery(id,focusSelect.value,byId('mwFlexible').checked);if(!p||!selectedRoute())return;
 history.replaceState(null,'',location.pathname+'?'+p);showResume();
});
byId('mwClearSession').addEventListener('click',()=>{history.replaceState(null,'',location.pathname);showResume();});
showResume();

resume.addEventListener('click',async event=>{event.preventDefault();if(busy)return;const saved=resumePoint(new URLSearchParams(location.search));if(!saved.saved)return;focusSelect.value=saved.phase;byId('mwFlexible').checked=saved.flexible;older=[];if(await loadPage(0,saved.id,saved.id))projectSelect.focus();});
function updateFocusStatus(){const count=Array.from(byId('mwWorkspaces').children).filter(x=>x.dataset.current==='true').length;byId('mwFocusStatus').textContent=byId('mwFlexible').checked?'Focused view: '+count+' relevant workspace(s). Uncheck to show all.':'All workspaces shown.';}
byId('mwFlexible').addEventListener('change',updateFocusStatus);
paint();loadPage(0,initialProject,initialProject);
