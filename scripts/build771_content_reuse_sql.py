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
