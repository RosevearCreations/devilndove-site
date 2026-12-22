// Read-only private concept catalogue: CAIP remains the source and secure-review authority.
const CATALOGUE_SQL = `
 SELECT cp.creative_project_id AS project_id, cwp.project_title, cwp.summary,
        f.creative_asset_id AS asset_id, f.original_filename AS filename
 FROM creative_work_projects cwp
 JOIN creative_projects cp ON cp.source_type='creative_work_project'
   AND cp.source_id=CAST(cwp.creative_work_project_id AS TEXT)
 JOIN caip_media_upload_files f ON f.creative_project_id=cp.creative_project_id
 JOIN creative_assets ca ON ca.creative_asset_id=f.creative_asset_id
   AND ca.creative_project_id=cp.creative_project_id
 WHERE cwp.project_type='research'
   AND LOWER(cwp.project_title) LIKE 'dovlin%jewellery%'
   AND COALESCE(cwp.product_id,0)=0 AND COALESCE(cp.product_id,0)=0
   AND f.upload_status='uploaded' AND f.privacy_state='private'
   AND f.rights_status IN ('needs_review','internal_only')
   AND f.consent_state NOT IN ('blocked','revoked')
   AND ca.asset_status='active'
   AND ca.rights_status IN ('needs_review','internal_only')
   AND f.media_type='image'
   AND f.creative_asset_id>0
 ORDER BY cp.creative_project_id DESC, f.original_filename ASC
 LIMIT 200`;
export async function listDovlinPrivateJewellery(db) {
 const {results=[]}=await db.prepare(CATALOGUE_SQL).all();
 const projects=new Map();
 for(const row of results){
  const id=Number(row.project_id),asset=Number(row.asset_id);
  if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(asset)||asset<1)continue;
  if(!projects.has(id))projects.set(id,{project_id:id,title:String(row.project_title||''),summary:String(row.summary||''),assets:[]});
  const project=projects.get(id);
  if(!project.assets.some(x=>x.asset_id===asset))
   project.assets.push({asset_id:asset,filename:String(row.filename||'')});
 }
 return [...projects.values()];
}
