#!/usr/bin/env python3
"""Build 791: compare two isolated, independently supplied workshop SQLite snapshots.
Read-only; outputs table counts and match booleans, never record contents or raw hashes.
This is a scoped recovery rehearsal, not a backup creator or live restore tool.
"""
import argparse
import hashlib
import json
import sqlite3
import tempfile
from pathlib import Path

TABLES = {
    "creative_work_projects": "",
    "creative_work_events": "",
    "creative_work_outputs": "",
    "creative_project_operations": "",
    "creative_project_operation_dependencies": "",
    "creative_project_operation_resources": "",
    "creative_work_order_events": "",
    "creative_project_production_runs": "",
    "creative_project_production_run_material_evidence": "",
    "creative_project_production_run_qa_checks": "",
    "creative_project_production_run_handoffs": "",
    "creative_project_inventory_posts": "",
    "creative_project_inventory_reversals": "",
    "creative_resource_calendar_entries": "",
    "maker_project_bom_lines": "",
    "maker_finished_pieces": "",
    "maker_quality_attempts": "",
    "maker_commission_completion_reviews": "",
    "app_settings": " WHERE setting_key LIKE 'site.admin.workshop_production.v657.%'",
    "admin_action_audit": " WHERE target_type='creative_work_project' AND request_path='/api/admin/workshop-production-657'",
}
MAX_ROWS = 250000

def value(v):
    if isinstance(v, bytes):
        return ["blob", v.hex()]
    return [type(v).__name__, v]

def snapshot(path):
    if not path.is_file():
        raise ValueError("Snapshot file missing")
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("BEGIN")
        integrity = db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        fk = sum(1 for _ in db.execute("PRAGMA foreign_key_check"))
        result = {}
        for table, where in TABLES.items():
            schema = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
            if not schema:
                result[table] = None
                continue
            cursor = db.execute('SELECT * FROM "' + table + '"' + where)
            hashes = []
            for row in cursor:
                if len(hashes) >= MAX_ROWS:
                    raise ValueError("Snapshot scope exceeds verified row bound")
                encoded = json.dumps([value(v) for v in row], ensure_ascii=True, separators=(",", ":")).encode()
                hashes.append(hashlib.sha256(encoded).digest())
            digest = hashlib.sha256()
            for item in sorted(hashes):
                digest.update(item)
            result[table] = (len(hashes), digest.digest(), schema[0], tuple(c[0] for c in cursor.description))
        return integrity, fk, result
    finally:
        db.close()

def compare(source, restored):
    if source.resolve() == restored.resolve() or source.samefile(restored):
        raise ValueError("Source and restore must be distinct files")
    i1, f1, a = snapshot(source)
    i2, f2, b = snapshot(restored)
    details = {}
    for name in TABLES:
        x, y = a[name], b[name]
        details[name] = {"source_rows": x[0] if x else None, "restored_rows": y[0] if y else None,
                         "match": x is not None and y is not None and x == y}
    passed = i1 and i2 and f1 == f2 == 0 and all(d["match"] for d in details.values())
    return {"build": 791, "state": "MATCHED_SCOPE" if passed else "REVIEW_REQUIRED",
            "source_integrity": i1, "restore_integrity": i2, "source_fk_violations": f1,
            "restore_fk_violations": f2, "tables": details, "live_restore_performed": False,
            "backup_freshness_verified": False, "media_recovery_verified": False,
            "full_business_continuity_verified": False}

def fixture(path):
    with sqlite3.connect(path) as db:
        for table in TABLES:
            if table == "app_settings":
                db.execute("CREATE TABLE app_settings(setting_key TEXT,setting_value TEXT)")
                db.execute("INSERT INTO app_settings VALUES('site.admin.workshop_production.v657.17','private sample')")
            elif table == "admin_action_audit":
                db.execute("CREATE TABLE admin_action_audit(target_type TEXT,request_path TEXT,details_json TEXT)")
                db.execute("INSERT INTO admin_action_audit VALUES('creative_work_project','/api/admin/workshop-production-657','private sample')")
            else:
                db.execute('CREATE TABLE "' + table + '"(id INTEGER PRIMARY KEY, value TEXT)')
                db.execute('INSERT INTO "' + table + '" VALUES(1,?)', ("fixture",))

def self_test():
    with tempfile.TemporaryDirectory() as d:
        a, b = Path(d)/"source.sqlite", Path(d)/"restored.sqlite"
        fixture(a)
        fixture(b)
        def require(condition):
            if not condition:
                raise RuntimeError("Recovery fixture failed")
        require(compare(a,b)["state"] == "MATCHED_SCOPE")
        try:
            compare(a,a)
        except ValueError:
            pass
        else:
            raise RuntimeError("Same-file input accepted")
        with sqlite3.connect(b) as db:
            db.execute("UPDATE creative_work_events SET value='changed'")
        require(not compare(a,b)["tables"]["creative_work_events"]["match"])
        with sqlite3.connect(b) as db:
            db.execute("DROP TABLE creative_work_outputs")
            db.execute("DELETE FROM app_settings")
        report = compare(a,b)
        require(report["state"] == "REVIEW_REQUIRED")
        require(report["tables"]["creative_work_outputs"]["restored_rows"] is None)
        require(not report["tables"]["app_settings"]["match"])
        require("private sample" not in json.dumps(report))
        require(report["live_restore_performed"] is False)
    print("BUILD 791: isolated fixture recovery checks passed")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path)
    p.add_argument("--restored", type=Path)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        return 0
    if not args.source or not args.restored:
        p.error("Provide two independent local SQLite snapshots")
    try:
        report = compare(args.source, args.restored)
    except (OSError, sqlite3.Error, ValueError):
        print(json.dumps({"build":791,"state":"UNAVAILABLE","live_restore_performed":False}))
        return 2
    print(json.dumps(report, indent=2))
    return 0 if report["state"] == "MATCHED_SCOPE" else 1

if __name__ == "__main__":
    raise SystemExit(main())
