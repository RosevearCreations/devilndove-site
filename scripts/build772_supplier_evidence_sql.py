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

# Build 805 — exercise the exact new item-scoped provenance and lifecycle reads.
selects=re.findall(r'db\.prepare\(\x60(SELECT.*?)\x60\)',section,re.S)
assert len(selects)==3
db.executescript("""
CREATE TABLE inventory_manufacturers(manufacturer_id INTEGER,manufacturer_name TEXT);
CREATE TABLE inventory_manufacturer_links(site_item_inventory_id INTEGER,manufacturer_id INTEGER,verification_status TEXT,evidence_reference TEXT);
CREATE TABLE inventory_tool_lifecycle_profiles(site_item_inventory_id INTEGER,lifecycle_status TEXT,condition_status TEXT,next_service_at TEXT,replacement_priority TEXT,replacement_cost_cents INTEGER,reviewed_at TEXT);
INSERT INTO inventory_manufacturers VALUES(1,'Maker A'),(2,'Maker B');
INSERT INTO inventory_manufacturer_links VALUES(1,1,'verified','Original label'),(2,2,'pending',NULL);
INSERT INTO inventory_tool_lifecycle_profiles VALUES(1,'active','service_due','2026-12-01','high',12000,'2026-11-30'),(2,'retired','unsafe',NULL,'normal',NULL,NULL);
""")
before=db.total_changes
assert db.execute(selects[1],(1,)).fetchone()==('verified','Original label','Maker A')
assert db.execute(selects[1],(2,)).fetchone()==('pending',None,'Maker B')
assert db.execute(selects[1],(3,)).fetchone() is None
assert db.execute(selects[2],(1,)).fetchone()==('active','service_due','2026-12-01','high',12000,'2026-11-30')
assert db.execute(selects[2],(3,)).fetchone() is None
assert db.total_changes==before
root=Path(__file__).resolve().parents[1]
client=(root/'public/js/admin-vendor-reviews.js').read_text()
assert 'epoch!==purchaseEpoch||itemId!==state.inventoryId' in client
assert 'Source item mismatch' in client
assert 'review=purchasing&inventory_id=' in client
assert 'affiliate relationships' in client
assert 'No purchase is placed.' in client
css=(root/'css/styles.css').read_text().split('/* Build 805 — owner-observed',1)[1]
for selector in ['shopIntentHeading','dd-brand-v3-promo-grid','site-inventory-form-actions']:
    assert selector in css
assert 'background:#211a30!important' in css and 'object-fit:contain!important' in css
assert 'styles.css?v=805' in (root/'shop/index.html').read_text()
assert 'styles.css?v=805-inventory' in (root/'admin/inventory-operations/index.html').read_text()
print('BUILD805_PURCHASE_REVIEW=PASS; isolated source rows, no mutations, stale response and screenshot CSS source guards; not live visual acceptance')
