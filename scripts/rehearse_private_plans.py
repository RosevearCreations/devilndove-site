"""Build 814 private planning rehearsal. No external database, network or provider.
Only the operation, BOM and quality tables are canonical. Their parents are test doubles.
Use python scripts/rehearse_private_plans.py /private/path/to/pilot.json.
"""
import hashlib
import json
import sqlite3
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = """
CREATE TABLE maker_traveler_runs(maker_traveler_run_id INTEGER PRIMARY KEY,creative_work_project_id INTEGER);
CREATE TABLE creative_project_production_runs(creative_project_production_run_id INTEGER PRIMARY KEY,
 creative_work_project_id INTEGER,run_status TEXT,accepted_quantity INTEGER);
CREATE TABLE creative_project_production_run_qa_checks(creative_project_production_run_id INTEGER,qa_status TEXT);
CREATE TABLE creative_work_events(creative_work_event_id INTEGER PRIMARY KEY,creative_work_project_id INTEGER,
 entry_status TEXT,media_url TEXT);
CREATE TABLE admin_action_audit(action_type TEXT,target_type TEXT,target_key TEXT);
CREATE TABLE products(product_id INTEGER PRIMARY KEY,status TEXT,review_status TEXT);
CREATE TABLE creative_project_inventory_reversals(creative_project_inventory_reversal_id INTEGER PRIMARY KEY);
CREATE TABLE users(user_id INTEGER PRIMARY KEY);
INSERT INTO users VALUES(1);
CREATE TABLE creative_work_projects(creative_work_project_id INTEGER PRIMARY KEY, demo_key TEXT UNIQUE);
CREATE TABLE inventory_processes(inventory_process_id INTEGER PRIMARY KEY, demo_key TEXT UNIQUE);
CREATE TABLE site_item_inventory(site_item_inventory_id INTEGER PRIMARY KEY, demo_key TEXT UNIQUE,
 source_type TEXT,is_active INTEGER,on_hand_quantity INTEGER,unit TEXT);
CREATE TABLE inventory_purchase_lots(inventory_purchase_lot_id INTEGER PRIMARY KEY, site_item_inventory_id INTEGER);
CREATE TABLE creative_project_inventory_posts(creative_project_inventory_post_id INTEGER PRIMARY KEY);
"""

def require(ok):
    if not ok:
        raise ValueError("invalid or conflicting private pilot data")

def create_fixture(db, data):
    db.executescript(SCHEMA)
    for name in ("0012_release467_hybrid_creative_project_operations.sql",
                 "0041_release467_project_bom_actual_usage.sql",
                 "0043_release467_finished_quality_rework_salvage.sql"):
        db.executescript((ROOT/"migrations"/"canonical"/name).read_text())
    for project in data["projects"]:
        require(project["state"]=="draft" and project["publish"] is False and project["sale_allowed"] is False)
        db.execute("INSERT INTO creative_work_projects(demo_key) VALUES(?)",(project["id"],))
    for material in data["materials"]:
        db.execute("INSERT INTO site_item_inventory(demo_key,source_type,is_active,on_hand_quantity,unit) VALUES(?,'supply',1,?,?)",
                   (material["id"],material["quantity"],material["unit"]))
    for op in data["operations"]:
        db.execute("INSERT INTO inventory_processes(demo_key) VALUES(?)",(op["id"],))

def apply_plans(db,data):
    projects=dict(db.execute("SELECT demo_key,creative_work_project_id FROM creative_work_projects"))
    processes=dict(db.execute("SELECT demo_key,inventory_process_id FROM inventory_processes"))
    stock={key:(row,qty,unit) for key,row,qty,unit in db.execute(
        "SELECT demo_key,site_item_inventory_id,on_hand_quantity,unit FROM site_item_inventory")}
    for op in data["operations"]:
        require(op["status"]=="planned")
        key=(projects[op["project"]],op["sequence"])
        fields=(processes[op["id"]],op["title"],"planned",op["id"])
        prior=db.execute("""SELECT inventory_process_id,operation_title,plan_status,notes
            FROM creative_project_operations WHERE creative_work_project_id=? AND operation_order=?""",key).fetchone()
        if prior is None:
            db.execute("""INSERT INTO creative_project_operations
                (creative_work_project_id,operation_order,inventory_process_id,operation_title,plan_status,notes)
                VALUES(?,?,?,?,?,?)""",key+fields)
        else:
            require(prior==fields)
    for line in data["planned_materials"]:
        item,qty,unit=stock[line["material"]]
        require(0<line["quantity"]<=qty)
        key=("private-training-"+line["id"],)
        fields=(projects[line["project"]],item,line["quantity"],unit,1,unit,"Synthetic plan only","planned",1)
        columns="""creative_work_project_id,site_item_inventory_id,planned_usage_quantity,
            usage_unit_label_snapshot,usage_units_per_stock_unit_snapshot,stock_unit_label_snapshot,
            line_note,line_status,created_by_user_id"""
        prior=db.execute(f"SELECT {columns} FROM maker_project_bom_lines WHERE request_key=?",key).fetchone()
        if prior is None:
            db.execute(f"INSERT INTO maker_project_bom_lines(request_key,{columns}) VALUES(?,?,?,?,?,?,?,?,?,?)",key+fields)
        else:
            require(prior==fields)

def validate_scenarios(data):
    # Reconcile synthetic cents only. No customer, payment or ledger rows are written.
    def whole(value):
        return type(value) is int and 0 <= value <= 1_000_000_000

    projects={r["id"]:r["quantity_planned"] for r in data["projects"]}
    require(all(whole(qty) and qty>0 for qty in projects.values()))
    require({r["project"] for r in data["yield_scenarios"]}==set(projects))
    for row in data["yield_scenarios"]:
        require(row["release_allowed"] is False)
        require(all(whole(row[k]) for k in ("produced","rejected","remaining_review")))
        require(row["rejected"]+row["remaining_review"]==row["produced"]==projects[row["project"]])
    require({m["project"] for m in data["media_requirements"]}==set(projects))
    require(all(m["public_use"] is False for m in data["media_requirements"]))
    buyer,=data["customers"]
    require(buyer["login_enabled"] is False and buyer["communications_enabled"] is False)
    quote,=data["commission_scenarios"]
    require(quote["customer"]==buyer["id"] and quote["project"] in projects)
    require(quote["state"]=="simulated_only" and quote["currency"]=="CAD")
    require(all(whole(quote[k]) for k in ("subtotal_cents","tax_cents","total_cents")))
    require(quote["subtotal_cents"]+quote["tax_cents"]==quote["total_cents"])
    payments=data["payment_scenarios"]
    require({p["kind"] for p in payments}=={"simulated_deposit","simulated_balance"})
    require(all(p["quote"]==quote["id"] and p["external_operation"] is False
                and whole(p["cents"]) for p in payments))
    require(sum(p["cents"] for p in payments)==quote["total_cents"])
    amounts={key:0 for key in projects}
    materials={r["id"]:r for r in data["materials"]}
    used={key:0 for key in materials}
    for line in data["planned_materials"]:
        item=materials[line["material"]]
        require(whole(item["unit_cost_cents"]) and whole(item["quantity"]) and whole(line["quantity"]))
        used[line["material"]]+=line["quantity"]
        require(used[line["material"]]<=item["quantity"])
        amounts[line["project"]]+=line["quantity"]*item["unit_cost_cents"]
    return dict(simulated_quote_cents=quote["total_cents"],planned_material_cents=sum(amounts.values()))

def apply_quality(db,data):
    projects=dict(db.execute("SELECT demo_key,creative_work_project_id FROM creative_work_projects"))
    for row in data["yield_scenarios"]:
        for outcome,qty in (("reject",row["rejected"]),("learning_only",row["remaining_review"])):
            if not qty:
                continue
            key="training-"+row["id"]+"-"+outcome
            fields=(projects[row["project"]],outcome,qty,"unreviewed")
            digest=hashlib.sha256(json.dumps([key,*fields]).encode()).hexdigest()
            previous=db.execute("""SELECT maker_quality_attempt_id,creative_work_project_id,outcome,
                attempted_quantity,safety_state,payload_sha256 FROM maker_quality_attempts
                WHERE request_key=?""",(key,)).fetchone()
            if previous is None:
                attempt=db.execute("""INSERT INTO maker_quality_attempts
                    (creative_work_project_id,outcome,attempted_quantity,safety_state,attempt_key,
                     request_key,payload_sha256,failure_cause,lessons_learned,reviewed_by_user_id)
                    VALUES(?,?,?,?,?,?,?,?,?,1)""",fields+(key,key,digest,
                    "Synthetic rejection scenario" if outcome=="reject" else None,
                    "Training only. No physical sample or safety approval.")).lastrowid
                hold_hash=hashlib.sha256((digest+"-hold").encode()).hexdigest()
                db.execute("""INSERT INTO maker_quality_release_reviews
                    (maker_quality_attempt_id,decision,review_note,reviewed_by_user_id,request_key,payload_sha256)
                    VALUES(?,'hold','Private synthetic rehearsal only',1,?,?)""",(attempt,key+"-hold",hold_hash))
            else:
                require(previous[1:]==fields+(digest,))
                attempt=previous[0]
            require(db.execute("""SELECT decision FROM maker_quality_release_reviews
                WHERE maker_quality_attempt_id=?""",(attempt,)).fetchall()==[("hold",)])

def rehearse(data):
    require(data["schema"]=="dnd-private-training-pilot-logical-v1" and data["private_training_only"] is True
            and data["production_import_authorized"] is False and data["native_app_schema"] is False)
    for group,size in (("projects",2),("materials",5),("operations",6),("planned_materials",5),
                       ("yield_scenarios",2),("customers",1),("commission_scenarios",1),("payment_scenarios",2)):
        rows=data[group]
        require(len(rows)==size and len({r["id"] for r in rows if r["id"].startswith("DND-DEMO-")})==size)
    simulation=validate_scenarios(data)
    with TemporaryDirectory() as tmp:
        path=Path(tmp)/"plans.sqlite"
        for attempt in range(2):
            db=sqlite3.connect(path)
            try:
                db.execute("PRAGMA foreign_keys=ON")
                with db:
                    if not attempt:
                        create_fixture(db,data)
                        before=db.execute("SELECT * FROM site_item_inventory ORDER BY 1").fetchall()
                    apply_plans(db,data)
                    apply_quality(db,data)
                    if attempt:
                        require(db.total_changes==0)
                    require(not db.execute("PRAGMA foreign_key_check").fetchall())
                    require(db.execute("SELECT * FROM site_item_inventory ORDER BY 1").fetchall()==before)
                    counts=[db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in
                            ("creative_project_operations","maker_project_bom_lines","maker_project_bom_actual_links","creative_project_inventory_posts")]
                    require(counts==[6,5,0,0])
                    held=db.execute("SELECT COUNT(*) FROM maker_quality_release_reviews WHERE decision='hold'").fetchone()[0]
                    require(held==sum(int(r[k]>0) for r in data["yield_scenarios"] for k in ("rejected","remaining_review")))
                    require(not db.execute("SELECT 1 FROM products").fetchone())
            finally:
                db.close()
    return dict(**simulation,quality_holds=held,synthetic=True,operations=6,planned_lines=5,retry_writes=0,stock_changes=0,live_import=False)

if __name__=="__main__":
    print(json.dumps(rehearse(json.loads(Path(sys.argv[1]).read_text()))))
