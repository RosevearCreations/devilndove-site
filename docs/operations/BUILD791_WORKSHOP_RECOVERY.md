# Builds 789–791 — workshop reporting, audit and recovery

The existing Workshop Production evidence panel now displays bounded counts of reviewed runs, QA exceptions, postings and commission holds. These are not whole-business or financial totals. Build 790 reconciles stored review receipts against the existing audit trail.

Build 791 adds a read-only local recovery comparison. Obtain a consistent authorized D1 snapshot and a separate isolated restored SQLite copy via existing backup/recovery procedures. Never run a restore against Production or use live credentials in this script. Run:

`python scripts/build791_workshop_recovery.py --source source.sqlite --restored restored.sqlite`

The output contains counts and match flags for 20 named workshop tables/scopes, integrity and foreign-key results; no record bodies or hashes are printed. Same-file inputs, missing tables, changed rows, incompatible schemas, failed reads and over-limit scopes fail closed. Run `python scripts/build791_workshop_recovery.py --self-test` for synthetic local regression. Use private storage and authorized retention for real snapshots; do not upload them to public CI artifacts. MATCHED_SCOPE is not proof of current backup freshness, media recovery, disaster recovery RTO/RPO, or full business continuity. A real independently witnessed Development restore and separate R2/media restore are still necessary; no live restore or backup is performed by this release.
