"""Build 814 private planning rehearsal. No external database, network or provider.
Only the operation and BOM tables are canonical. Their parents are test doubles.
Use python scripts/rehearse_private_plans.py /private/path/to/pilot.json.
"""
import json
import sqlite3
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = """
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
                 "0041_release467_project_bom_actual_usage.sql"):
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

def rehearse(data):
    require(data["schema"]=="dnd-private-training-pilot-logical-v1" and data["private_training_only"] is True
            and data["production_import_authorized"] is False and data["native_app_schema"] is False)
    for group,size in (("projects",2),("materials",5),("operations",6),("planned_materials",5)):
        rows=data[group]
        require(len(rows)==size and len({r["id"] for r in rows if r["id"].startswith("DND-DEMO-")})==size)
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
                    if attempt:
                        require(db.total_changes==0)
                    require(not db.execute("PRAGMA foreign_key_check").fetchall())
                    require(db.execute("SELECT * FROM site_item_inventory ORDER BY 1").fetchall()==before)
                    counts=[db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in
                            ("creative_project_operations","maker_project_bom_lines","maker_project_bom_actual_links","creative_project_inventory_posts")]
                    require(counts==[6,5,0,0])
            finally:
                db.close()
    return dict(synthetic=True,operations=6,planned_lines=5,retry_writes=0,stock_changes=0,live_import=False)

if __name__=="__main__":
    print(json.dumps(rehearse(json.loads(Path(sys.argv[1]).read_text()))))
