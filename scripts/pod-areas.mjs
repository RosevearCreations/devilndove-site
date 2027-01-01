// Provider catalogue print positions, not template approval or production authority.
const code=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_-]{0,59}$/.test(s);
const dimension=n=>Number.isSafeInteger(n)&&n>0&&n<=20000;
export function printAreas(raw){
 if(!Array.isArray(raw)||!raw.length||raw.length>30)return [];
 const areas=[],seen=new Set();
 for(const p of raw){
  if(!code(p?.position)||!code(p?.decoration_method)||!dimension(p.width)||!dimension(p.height)||seen.has(p.position))return [];
  seen.add(p.position);
  areas.push({position:p.position,decoration:p.decoration_method,width:p.width,height:p.height});
 }
 return areas.sort((a,b)=>a.position.localeCompare(b.position,'en'));
}
export function recordedArea(catalog,position){
 if(typeof position!=='string'||!Array.isArray(catalog?.areas)||!catalog.areas.length||catalog.areas.length>30)return null;
 const rows=catalog.areas.map(p=>({position:p?.position,decoration_method:p?.decoration,width:p?.width,height:p?.height}));
 const areas=printAreas(rows);
 return areas.find(p=>p.position===position.trim().toLowerCase())||null;
}
export function areaEvidence(catalog,proof){
 const p=recordedArea(catalog,proof?.area);
 return !!p&&proof.plan?.templateW===p.width&&proof.plan?.templateH===p.height&&
  proof.areaProof?.position===p.position&&proof.areaProof?.decoration===p.decoration&&
  proof.areaProof?.width===p.width&&proof.areaProof?.height===p.height&&
  proof.areaProof?.revision===catalog.row?.revision;
}
