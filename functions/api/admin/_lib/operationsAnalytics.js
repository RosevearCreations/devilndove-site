// Build 384 — pure, conservative aggregation over bounded source-owned samples.
export const sample=(result,max=100)=>{const raw=Array.isArray(result?.results)?result.results:[];return {rows:raw.slice(0,max),truncated:raw.length>max,limit:max};};
export function summarize(sources){
 const projects=sources.projects.rows,requests=sources.requests.rows,work=sources.work.rows,materials=sources.materials.rows,
   calendar=sources.calendar.rows,commission=sources.commission.rows,finance=sources.finance.rows;
 const count=(array,pred)=>array.filter(pred).length;
 const sum=(array,fn)=>array.reduce((total,row)=>total+(Number(fn(row))||0),0);
 const activeCalendar=count(calendar,x=>x.entry_status==='active');
 const data={
   projects:{sample_count:projects.length,active:count(projects,x=>x.project_status!=='archived'),archived:count(projects,x=>x.project_status==='archived')},
   custom_requests:{sample_count:requests.length,pending_review:count(requests,x=>['new','reviewing','quote_needed'].includes(x.status)),accepted:count(requests,x=>x.status==='accepted')},
   work:{sample_count:work.length,time_entries:count(work,x=>x.event_kind==='time'),work_minutes:sum(work,x=>x.event_kind==='time'?x.minutes_worked:0),milestones:count(work,x=>x.event_kind==='milestone')},
   materials:{reservation_rows:materials.length,open_reservations:count(materials,x=>Number(x.original_stock_quantity)>Number(x.released_stock_quantity)),unreleased_stock_units:null,inventory_cost_postings_created:0},
   calendar:{sample_count:calendar.length,active_events:activeCalendar,maintenance_holds:count(calendar,x=>x.entry_status==='active'&&x.entry_kind==='maintenance'),overrides:count(calendar,x=>Number(x.override_conflict)===1)},
   customer_review:{sample_count:commission.length,customer_progress_approvals:count(commission,x=>x.event_kind==='progress_approval')},
   finance_reviews:{sample_count:finance.length,source_verified:count(finance,x=>x.review_result==='source_verified'),needs_reconciliation:count(finance,x=>x.review_result==='needs_reconciliation')}
 };
 return {modules:data,sample_limits:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,{rows:v.rows.length,limit:v.limit,truncated:v.truncated}])),
  any_truncated:Object.values(sources).some(v=>v.truncated),count_is_global:false,history_complete:false,financial_totals_available:false};
}

 // Build 810 — proposed dedicated private workshop-summary custody contract.
 // Not interchangeable with health telemetry, provider trust probes or operational ACKs.
 const masters810=new Set(['ai-data-platform','rosevear-comms-hub','rosevear-ai-hub']);
 const hex810=(bytes)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 const h810=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const rev810=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
 const uuid810=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/.test(v);
 const canonical810=v=>Array.isArray(v)?'['+v.map(canonical810).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical810(v[k])).join(',')+'}':JSON.stringify(v);
 const bytes810=v=>new TextEncoder().encode(canonical810(v));
 const hash810=async v=>hex810(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes810(v))));
 const exact810=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
 const count810=v=>Number.isSafeInteger(v)&&v>=0&&v<=100;
 const fresh810=(p,now)=>Number.isSafeInteger(p.issuedAtMs)&&Number.isSafeInteger(p.expiresAtMs)&&p.issuedAtMs<=now&&p.expiresAtMs>now&&p.expiresAtMs>p.issuedAtMs&&p.expiresAtMs-p.issuedAtMs<=60000;
 function aggregate810(s){
  if(!s||s.count_is_global!==false||s.history_complete!==false)throw Error('summary scope');
  const groups=['projects','work','materials','calendar','finance'];
  const limits=Object.fromEntries(groups.map(k=>{const v=s.sample_limits?.[k];if(!v||!count810(v.rows)||v.limit!==100||typeof v.truncated!=='boolean')throw Error('summary coverage');return [k,{rows:v.rows,truncated:v.truncated}]}));
  const m=s.modules;
  const counts={activeProjects:m.projects.active,archivedProjects:m.projects.archived,timeEntries:m.work.time_entries,openReservations:m.materials.open_reservations,maintenanceHolds:m.calendar.maintenance_holds,financeReviewsNeedingReconciliation:m.finance_reviews.needs_reconciliation};
  if(!Object.values(counts).every(count810)||counts.activeProjects+counts.archivedProjects!==limits.projects.rows||counts.timeEntries>limits.work.rows||counts.openReservations>limits.materials.rows||counts.maintenanceHolds>limits.calendar.rows||counts.financeReviewsNeedingReconciliation>limits.finance.rows)throw Error('invalid counts');
  return {counts,limits,countIsGlobal:false,historyComplete:false,financialTotalsIncluded:false};
 }
 export async function signWorkshopSummary810(summary,{target,challenge,sourceCommit,signer,now=Date.now()}={}){
  if(!masters810.has(target)||!h810(challenge)||!rev810(sourceCommit)||typeof signer!=='function'||!Number.isSafeInteger(now))return null;
  try{
   const payload={schema:'rosevear.dnd.workshop-summary810.v1',topology:'rosevear-master-shell-seven-apps.v1',issuer:'devilndove',audience:target,sourceCommit,eventId:crypto.randomUUID(),challenge,issuedAtMs:now,expiresAtMs:now+60000,purpose:'WORKSHOP_AGGREGATE_REVIEW_ONLY',aggregate:aggregate810(summary),customerDataIncluded:false,authorizesAction:false};
   const signature=await signer(bytes810(payload));if(!(signature instanceof Uint8Array)||signature.length!==64)return null;
   const envelope={payload,signature:hex810(signature)};
   return {envelope,summaryDigest:await hash810(envelope),receiverVerified:false,committedReadbackVerified:false,networkSent:false};
  }catch{return null;}
 }
 // Pins and expected digests must be obtained from independently enrolled, private configuration.
 // A matching signed claim alone is not proof of actual independent database readback.
 const common810=['schema','issuer','audience','sourceCommit','summaryDigest','challenge','receiptId','issuedAtMs','expiresAtMs','customerDataIncluded','authorizesAction'];
 export async function reviewWorkshopReceipts810({receipt,readback,expected,pins,now=Date.now()}={}){
  const hold={signedClaimsCorrelated:false,receiverAcceptanceVerified:false,committedReadbackVerified:false,operationalAck:false};
  try{
   if(!expected||!masters810.has(expected.target)||!masters810.has(expected.auditor)||expected.auditor===expected.target||!h810(expected.summaryDigest)||!h810(expected.challenge)||!rev810(expected.sourceCommit)||!uuid810(expected.eventId)||!Number.isSafeInteger(expected.issuedAtMs)||expected.issuedAtMs>now||now-expected.issuedAtMs>=60000)return hold;
   const r=receipt?.payload,b=readback?.payload;
   const check=async(envelope,p,issuer,fields,schema)=>{
    if(!exact810(envelope,['payload','signature'])||!exact810(p,fields)||p.schema!==schema||p.issuer!==issuer||p.audience!=='devilndove'||p.sourceCommit!==expected.sourceCommit||p.summaryDigest!==expected.summaryDigest||p.challenge!==expected.challenge||p.eventId!==expected.eventId||!uuid810(p.receiptId)||p.customerDataIncluded!==false||p.authorizesAction!==false||!fresh810(p,now)||p.issuedAtMs<expected.issuedAtMs||p.expiresAtMs>expected.issuedAtMs+60000||!/^[a-f0-9]{128}$/.test(envelope.signature))return false;
    const pin=pins?.[issuer];if(!pin||pin.issuer!==issuer||pin.revoked!==false||pin.independentEnrollment!==true||!Number.isSafeInteger(pin.validFromMs)||!Number.isSafeInteger(pin.validUntilMs)||pin.validFromMs>p.issuedAtMs||pin.validUntilMs<=now||!(pin.spki instanceof Uint8Array)||pin.spki.length!==44||!h810(pin.spkiSha256))return false;
    const digest=hex810(new Uint8Array(await crypto.subtle.digest('SHA-256',pin.spki)));if(digest!==pin.spkiSha256)return false;
    const key=await crypto.subtle.importKey('spki',pin.spki,{name:'Ed25519'},false,['verify']);
    return crypto.subtle.verify('Ed25519',key,Uint8Array.from(envelope.signature.match(/../g),x=>parseInt(x,16)),bytes810(p));
   };
   if(!await check(receipt,r,expected.target,[...common810,'eventId','recordDigest','committedAtMs'],'rosevear.dnd.workshop-receipt810.v1')||!h810(r.recordDigest)||!Number.isSafeInteger(r.committedAtMs)||r.committedAtMs>r.issuedAtMs||r.committedAtMs<expected.issuedAtMs||r.issuedAtMs>now)return hold;
   if(!await check(readback,b,expected.auditor,[...common810,'eventId','recordDigest','receiptDigest','readbackAtMs'],'rosevear.dnd.workshop-readback810.v1')||pins[expected.target].spkiSha256===pins[expected.auditor].spkiSha256||b.receiptId!==r.receiptId||b.recordDigest!==r.recordDigest||b.receiptDigest!==await hash810(receipt)||!Number.isSafeInteger(b.readbackAtMs)||b.readbackAtMs<r.committedAtMs||b.readbackAtMs>b.issuedAtMs)return hold;
   return {...hold,signedClaimsCorrelated:true};
  }catch{return hold;}
 }
