#!/usr/bin/env python3
"""Build 812: reproducible release-wide maker rehearsal on isolated fixtures.
No live customer, payment, provider, equipment or database acceptance is inferred.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = sys.executable
TESTS = {
    "printing_capacity": ["node", "--test", "scripts/pod-printing.test.mjs"],
    "private_plans_814": [PY, "scripts/test_private_plans.py"],
    "maker_journeys_455": [PY, "scripts/release467_build455_maker_journey_acceptance.py"],
    "workshop_lifecycle_audit": ["node", "--test", "scripts/release467_build657_workshop_production_lifecycle.test.mjs"],
    "commissions_and_invoicing": ["node", "--test", "scripts/release467_build661_commissions_invoicing_profitability.test.mjs"],
    "isolated_db_restore": [PY, "scripts/build791_workshop_recovery.py", "--self-test"],
    "backup_freshness": [PY, "scripts/build794_workshop_backup_freshness.py", "--self-test"],
    "media_restore": [PY, "scripts/build795_workshop_media_recovery.py", "--self-test"],
    "ledger_reconciliation": ["node", "--test", "scripts/release467_build449_costs_math.test.mjs"],
    "stock_race": [PY, "scripts/build763_unique_stock_race.py"],
    "repeat_recipe": ["node", "--test", "scripts/build766_material_screen.test.mjs"],
    "sale_to_passport": [PY, "scripts/build764_member_custody_sql.py"],
    "transfer_consent": ["node", "scripts/build764_passport_contract.mjs"],
    "supplier_tool_review": [PY, "scripts/build772_supplier_evidence_sql.py"],
    "publication_consent": [PY, "scripts/build771_content_reuse_sql.py"],
    "dovlin_rights": ["node", "scripts/build744_dovlin_private_api_contract.mjs"],
    "checkout_tax": ["node", "scripts/release467_build78_checkout_reliability_runtime_test.mjs"],
    "order_reconciliation": ["node", "--test", "scripts/release467_build660_customer_checkout_shipping_returns.test.mjs"],
    "portfolio_management": ["node", "--test", "scripts/release467_build378_capacity.test.mjs"],
    "source_event_contract": ["node", "scripts/build726_event_inbox_inventory_fit_contract.mjs"],
    "signed_summary": ["node", "--test", "scripts/release467_build384_analytics.test.mjs"],
    "privacy_session_accessibility": ["node", "--test", "scripts/release467_build664_security_privacy_tenant_recovery.test.mjs"],
}
# Named execution groups are evidence coverage, not one connected live transaction.
GROUPS = {
    "supplier_overflow": ["printing_capacity"],
    "make_and_learn": ["private_plans_814", "maker_journeys_455", "workshop_lifecycle_audit", "repeat_recipe", "supplier_tool_review", "portfolio_management"],
    "inventory_to_aftercare": ["stock_race", "sale_to_passport", "transfer_consent", "ledger_reconciliation"],
    "commission_and_checkout": ["commissions_and_invoicing", "checkout_tax", "order_reconciliation"],
    "private_content_and_dovlin": ["publication_consent", "dovlin_rights", "privacy_session_accessibility"],
    "operational_continuity": ["isolated_db_restore", "backup_freshness", "media_restore", "workshop_lifecycle_audit"],
    "signed_cross_app_evidence": ["source_event_contract", "signed_summary", "privacy_session_accessibility"],
}
def main():
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], cwd=ROOT, text=True).strip()
    if not all(re.fullmatch("[0-9a-f]{40}", x) for x in [revision, tree]):
        raise RuntimeError("Revision evidence unavailable")
    # Do not pass service tokens, payment keys, DB endpoints or other runtime credentials.
    env = {k:v for k,v in os.environ.items() if k in {"PATH","HOME","USERPROFILE","SYSTEMROOT","TMP","TEMP","TMPDIR","LANG","LC_ALL","LD_LIBRARY_PATH"}}
    env.update({"PYTHONUTF8":"1","TZ":"UTC","CI":"true"})
    results = {}
    for name, cmd in TESTS.items():
        path = next(x for x in cmd if x.startswith("scripts/"))
        start = time.monotonic()
        try:
            run = subprocess.run(cmd, cwd=ROOT, env=env, text=True, capture_output=True,
                                 timeout=180 if name == "maker_journeys_455" else 90)
            state = "PASS" if run.returncode == 0 else "FAIL"
            code = run.returncode
        except subprocess.TimeoutExpired:
            state, code = "TIMEOUT", None
        except OSError:
            state, code = "UNAVAILABLE", None
        results[name] = {"script":path,"result":state,"exit_code":code,"duration_ms":round((time.monotonic()-start)*1000)}
        print(f"{name}: {state} ({results[name]['duration_ms']} ms) — {path}", flush=True)
        # These are synthetic tests, but avoid dumping uncontrolled diagnostics into a shared report.
        if state != "PASS":
            print(f"Inspect the failing test separately: {path}", file=sys.stderr)
    groups = {name:{"checks":names,"result":"PASS" if all(results[n]["result"]=="PASS" for n in names) else "FAIL"} for name,names in GROUPS.items()}
    ok = all(x["result"] == "PASS" for x in results.values())
    report = {
        "build":812,"git_revision":revision,"git_tree":tree,
        "scope":"isolated component and connected sale-to-passport fixtures; no full live end-to-end transaction",
        "fixture_state":"PASS" if ok else "FAIL","test_count":len(results),
        "tests":results,"journey_groups":groups,
        "live_acceptance":{"physical_workshop":"UNVERIFIED","provider_payment":"UNVERIFIED",
            "independent_receiver_readback":"UNVERIFIED","real_backup_restore":"UNVERIFIED",
            "original_device_accessibility":"UNVERIFIED","production_deployment":"REQUIRES_EXACT_LIVE_PROOF"},
    }
    output = Path(os.environ.get("RUNNER_TEMP", str(ROOT))) / "build812-rehearsal-report.json"
    output.write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    print("BUILD812_FIXTURE_REHEARSAL="+report["fixture_state"]+"; live evidence remains independently required")
    return 0 if ok else 1
if __name__ == "__main__":
    sys.exit(main())
