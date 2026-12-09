#!/usr/bin/env python3
"""Build 794: local, timed restore rehearsal with checksum-bound freshness evidence.
No remote writes, no production credentials, no raw record or fingerprint output.
An observed export window is not an independently certified provider snapshot time.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from build791_workshop_recovery import compare, fixture

MAX_EXPORT_BYTES = 512 * 1024 * 1024
MAX_AGE_HOURS = 24

def utcnow():
    return datetime.now(timezone.utc)

def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Missing timestamp")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("Timezone required")
    return result.astimezone(timezone.utc)

def digest(path):
    if not path.is_file() or not 0 < path.stat().st_size <= MAX_EXPORT_BYTES:
        raise ValueError("Missing or oversized export")
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def manifest(path, started, completed, origin):
    return {"schema": 794, "source": origin, "export_sha256": digest(path),
            "export_bytes": path.stat().st_size, "observed_export_started_at": started,
            "observed_export_completed_at": completed}

def freshness(path, record, now):
    if record.get("schema") != 794 or record.get("source") not in ("development_d1_export", "synthetic_fixture"):
        raise ValueError("Unrecognized manifest")
    if digest(path) != record.get("export_sha256") or path.stat().st_size != record.get("export_bytes"):
        raise ValueError("Export integrity mismatch")
    start = timestamp(record.get("observed_export_started_at"))
    end = timestamp(record.get("observed_export_completed_at"))
    if start > end or end > now or (end-start).total_seconds() > 3600:
        raise ValueError("Invalid export observation window")
    age = (now-start).total_seconds()
    return age, age <= MAX_AGE_HOURS*3600

def rehearsal(export, record, now=None):
    now = now or utcnow()
    age, fresh = freshness(export, record, now)
    with tempfile.TemporaryDirectory(prefix="workshop-794-") as d:
        source, restored = Path(d)/"source.sqlite", Path(d)/"restored.sqlite"
        start = time.monotonic()
        # Execute only a trusted, authorized D1 SQL export in an isolated local DB.
        # SQLite authorizer denies attachment and external database access.
        with sqlite3.connect(source) as db:
            db.enable_load_extension(False)
            db.set_authorizer(lambda op, p1, p2, database, trigger:
                sqlite3.SQLITE_DENY if op in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH)
                or (op == sqlite3.SQLITE_FUNCTION and str(p2).lower() in ("load_extension","writefile","readfile"))
                else sqlite3.SQLITE_OK)
            db.execute("PRAGMA foreign_keys=OFF")
            db.executescript(export.read_text(encoding="utf-8"))
        import_seconds = time.monotonic()-start
        start = time.monotonic()
        with sqlite3.connect(source.resolve().as_uri()+"?mode=ro", uri=True) as src, sqlite3.connect(restored) as dst:
            src.backup(dst)
        restore_seconds = time.monotonic()-start
        proof = compare(source, restored)
        if digest(export) != record["export_sha256"]:
            raise ValueError("Export changed during rehearsal")
    passed = fresh and proof["state"] == "MATCHED_SCOPE"
    return {**proof, "build":794, "state":"MATCHED_FRESH_EXPORT_SCOPE" if passed else "REVIEW_REQUIRED",
            "source":record["source"], "observed_export_age_seconds":round(age,3),
            "freshness_threshold_hours":MAX_AGE_HOURS, "observed_export_fresh":fresh,
            "export_checksum_matches_manifest":True, "local_sql_import_seconds":round(import_seconds,6),
            "local_restore_seconds":round(restore_seconds,6),
            "provider_snapshot_time_verified":False, "backup_freshness_verified":False,
            "independent_live_source_readback_verified":False, "durable_backup_retained":False,
            "production_contacted":False, "live_restore_performed":False,
            "actual_disaster_recovery_rto_verified":False}

def self_test():
    from datetime import timedelta
    with tempfile.TemporaryDirectory() as d:
        root=Path(d); dbfile=root/"fixture.sqlite"; export=root/"fixture.sql"
        fixture(dbfile)
        with sqlite3.connect(dbfile) as db:
            export.write_text("\n".join(db.iterdump()), encoding="utf-8")
        now=utcnow()
        rec=manifest(export, (now-timedelta(minutes=2)).isoformat(), (now-timedelta(minutes=1)).isoformat(), "synthetic_fixture")
        def require(condition):
            if not condition: raise RuntimeError("Build 794 fixture regression")
        report=rehearsal(export,rec,now)
        require(report["state"]=="MATCHED_FRESH_EXPORT_SCOPE")
        require(report["backup_freshness_verified"] is False and report["provider_snapshot_time_verified"] is False)
        require("private sample" not in json.dumps(report))
        stale={**rec,"observed_export_started_at":(now-timedelta(hours=26)).isoformat(),"observed_export_completed_at":(now-timedelta(hours=25,minutes=55)).isoformat()}
        require(rehearsal(export,stale,now)["state"]=="REVIEW_REQUIRED")
        for bad in ({**rec,"export_sha256":"0"*64},{**rec,"observed_export_completed_at":(now+timedelta(seconds=1)).isoformat()},{**rec,"observed_export_started_at":now.isoformat()}):
            try: rehearsal(export,bad,now)
            except ValueError: pass
            else: raise RuntimeError("Invalid evidence accepted")
        export.write_text(export.read_text()+"\nATTACH DATABASE ':memory:' AS unexpected;")
        bad=manifest(export,rec["observed_export_started_at"],rec["observed_export_completed_at"],"synthetic_fixture")
        try: rehearsal(export,bad,now)
        except sqlite3.Error: pass
        else: raise RuntimeError("Attachment permitted")
    print("BUILD 794: timed recovery and freshness fixture checks passed")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--export",type=Path)
    p.add_argument("--started")
    p.add_argument("--completed")
    args=p.parse_args()
    if args.self_test:
        self_test();return 0
    if not args.export or not args.started or not args.completed:
        p.error("Authorized local Development SQL export and observed UTC window required")
    try:
        report=rehearsal(args.export,manifest(args.export,args.started,args.completed,"development_d1_export"))
    except (OSError,ValueError,sqlite3.Error):
        print(json.dumps({"build":794,"state":"UNAVAILABLE","production_contacted":False,"live_restore_performed":False}))
        return 2
    print(json.dumps(report,sort_keys=True))
    return 0 if report["state"]=="MATCHED_FRESH_EXPORT_SCOPE" else 1

if __name__=="__main__":
    raise SystemExit(main())
