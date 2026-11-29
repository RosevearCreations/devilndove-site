#!/usr/bin/env python3
"""Run the actual purchasing evidence SELECT on isolated data."""
from pathlib import Path
import sqlite3,re
src=(Path(__file__).resolve().parents[1]/'functions/api/admin/inventory-vendor-reviews.js').read_text()
section=src.split('async function purchasingEvidence',1)[1].split('export async function onRequestGet',1)[0]
sql=re.search(r'db\.prepare\(\x60(SELECT.*?)\x60\)',section,re.S).group(1)
db=sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE inventory_vendor_reviews(site_item_inventory_id INTEGER,platform_code TEXT,vendor_name TEXT,rating_value REAL,verification_status TEXT,verified_at TEXT,publication_status TEXT);
INSERT INTO inventory_vendor_reviews VALUES(1,'local','A',4,'verified','2026-01-01','private'),(1,'local','A',2,'verified','2026-01-01','private'),(1,'local','A',5,'pending',NULL,'private'),(1,'local','A',0,'verified','2026-01-01','archived'),(1,'local','B',NULL,'verified','2026-01-01','private'),(1,'local','B',5,'verified',NULL,'private'),(2,'local','A',5,'verified','2026-01-01','private');
""")
before=db.total_changes
assert db.execute(sql,(1,)).fetchall()==[('local','A',3,2,3.0),('local','B',2,0,None)]
assert db.execute(sql,(2,)).fetchall()==[('local','A',1,1,5.0)]
assert db.execute(sql,(3,)).fetchall()==[]
assert db.total_changes==before
print('BUILD772_SUPPLIER_EVIDENCE=PASS; exact item, no archived or unverified scores, no mutations')
