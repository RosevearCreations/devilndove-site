#!/usr/bin/env python3
"""Execute Build 771 source SQL against isolated fixtures, no provider or live data."""
from pathlib import Path
import sqlite3,re
src=(Path(__file__).resolve().parents[1]/'functions/api/_lib/contentAutomationStudio.js').read_text()
section=src.split('async function writeDeliverables(',1)[1].split('export async function createOrRefreshContentProjectForProduct',1)[0]
query=re.search(r'UPDATE content_project_deliverables\s+SET title=.*?social_post_queue_id IS NULL',section,re.S).group()
db=sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE content_project_deliverables(content_project_deliverable_id INTEGER PRIMARY KEY,copy_locked INTEGER,approval_status TEXT,deliverable_status TEXT,social_post_queue_id INTEGER,title TEXT,caption TEXT,script_text TEXT,body_content TEXT,asset_plan_json TEXT,aspect_ratio TEXT,target_duration_seconds INTEGER,generated_by TEXT,updated_at TEXT);
INSERT INTO content_project_deliverables VALUES(1,0,'needs_review','planned',NULL,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(2,0,'approved','planned',NULL,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(3,0,'needs_review','published',NULL,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(4,1,'needs_review','planned',NULL,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(5,0,'needs_review','planned',99,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(6,0,'needs_review','rendering',NULL,'original',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
""")
for i in range(1,7):
 db.execute(query,('revised','caption','script','body','{}','16:9',30,'ready_for_review',i))
assert db.execute("SELECT content_project_deliverable_id FROM content_project_deliverables WHERE title='revised'").fetchall()==[(1,)]
db.executescript("""
CREATE TABLE content_project_media(content_project_media_id INTEGER,content_project_id INTEGER,is_selected INTEGER,safety_status TEXT);
INSERT INTO content_project_media VALUES(1,1,1,'public_allowed'),(2,1,0,'blocked');
ALTER TABLE content_project_deliverables ADD COLUMN content_project_id INTEGER;
UPDATE content_project_deliverables SET content_project_id=1;
""")
fields=re.findall(r'COUNT\(DISTINCT CASE WHEN [^\n]+? END\) AS \w+',src)
assert len(fields)>=5
result=db.execute('SELECT '+','.join(fields[:5])+' FROM content_project_media cpm JOIN content_project_deliverables cpd ON cpm.content_project_id=cpd.content_project_id').fetchone()
assert result==(1,1,1,1,1),result
print('BUILD771_SOURCE_SQL=PASS; approved and queued content preserved; distinct counts')

# Build 806 — exercise the actual publication approval/release compare-and-set SQL.
pub=(Path(__file__).resolve().parents[1]/'functions/api/_lib/contentPublications.js').read_text()
db.executescript("""
CREATE TABLE content_publications(content_publication_id INTEGER PRIMARY KEY,content_status TEXT,approved_by_user_id INTEGER,approved_at TEXT,published_by_user_id INTEGER,published_at TEXT,updated_at TEXT,title TEXT,summary TEXT,body_content TEXT,hero_media_url TEXT,media_urls_json TEXT,publication_slug TEXT,destination TEXT,hero_alt_text TEXT,meta_title TEXT,meta_description TEXT);
INSERT INTO content_publications VALUES(1,'review',NULL,NULL,NULL,NULL,NULL,'Title','Summary','Body',NULL,'[]','slug','workshop_journal',NULL,'Meta','Description');
""")
approve=re.search(r"UPDATE content_publications SET content_status='approved', approved_by_user_id=.*?meta_description IS \?",pub,re.S).group()
publish=re.search(r"UPDATE content_publications SET content_status='published', published_by_user_id=.*?meta_description IS \?",pub,re.S).group()
copy=('Title','Summary','Body',None,'[]','slug','workshop_journal',None,'Meta','Description')
assert db.execute(approve,(7,1,'review',*copy)).rowcount==1
stamp=db.execute('SELECT approved_at FROM content_publications WHERE content_publication_id=1').fetchone()[0]
assert db.execute(publish,(7,1,stamp,'changed',*copy[1:])).rowcount==0
assert db.execute(publish,(7,1,stamp,*copy)).rowcount==1
assert db.execute(publish,(7,1,stamp,*copy)).rowcount==0
assert "content_status NOT IN ('approved','published','archived')" in pub
assert "approved_by_user_id=NULL, approved_at=NULL" in pub
assert 'ON CONFLICT(social_post_key) DO NOTHING' in src
print('BUILD806_PUBLICATION_SQL=PASS; exact saved copy, stale copy refusal, one release, no regeneration overwrite')

# Run the real JS permission helper with isolated data, no provider/network.
import subprocess
subprocess.run(['node','--input-type=module','-e',r"""
import assert from 'node:assert/strict';
import {publicationSourceAllowed} from './functions/api/_lib/contentPublications.js';
const url='/assets/test-image.webp',now=Date.now();
const draft={content_project_id:1,destination:'website_gallery',media_urls_json:JSON.stringify([url]),hero_media_url:url};
const allowed={source_url:url,product_image_id:null,consent_record_id:3,source_metadata_json:'{}',consent_status:'granted',consent_scope:'website_gallery',public_use_allowed:1,expires_at:new Date(now+60000).toISOString()};
const check=async (row,media=[allowed])=>publicationSourceAllowed({prepare(sql){assert.match(sql,/content_project_id=\?/);return {bind(id,...urls){assert.equal(id,1);assert.ok(urls.includes(url));return this},async all(){return {results:media}}}}},row);
assert.equal(await check(draft),true);
for(const patch of [{consent_status:'revoked'},{consent_scope:'social_post'},{expires_at:new Date(now-1000).toISOString()},{public_use_allowed:0},{consent_record_id:null}])assert.equal(await check(draft,[{...allowed,...patch}]),false);
assert.equal(await check(draft,[]),false);
assert.equal(await check({...draft,hero_media_url:'/assets/not-reviewed.webp'}),false);
assert.equal(await check({...draft,destination:'workshop_journal',media_urls_json:'[]',hero_media_url:''}),true);
assert.equal(await check({...draft,media_urls_json:'[]',hero_media_url:''}),false);
assert.equal(await check(draft,[{...allowed,product_image_id:5,current_use:'all_public_ok',current_consent:4}]),false);
console.log('BUILD806_CURRENT_SOURCE_PERMISSION=PASS');
"""],cwd=Path(__file__).resolve().parents[1],check=True)
