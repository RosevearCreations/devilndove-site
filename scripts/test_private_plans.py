"""Entirely synthetic Build 814 fixtures, independent of the private pilot file."""
import sqlite3
import unittest
from rehearse_private_plans import rehearse, create_fixture, apply_quality

def fixture():
    def row(key, **fields):
        return dict(id="DND-DEMO-"+key, **fields)
    projects=[row(str(i),state="draft",publish=False,sale_allowed=False,quantity_planned=4) for i in range(2)]
    return dict(schema="dnd-private-training-pilot-logical-v1", private_training_only=True,
        production_import_authorized=False,native_app_schema=False,projects=projects,
        materials=[row(f"M{i}",unit="piece",quantity=3,unit_cost_cents=125) for i in range(5)],
        planned_materials=[row(f"B{i}",material=f"DND-DEMO-M{i}",project=projects[i%2]["id"],quantity=2) for i in range(5)],
        operations=[row(f"O{i}",status="planned",title="Synthetic step",sequence=1+i//2,
                        project=projects[i%2]["id"]) for i in range(6)],
        yield_scenarios=[row(f"Y{i}",project=p["id"],produced=4,rejected=i,
                             remaining_review=4-i,release_allowed=False) for i,p in enumerate(projects)],
        media_requirements=[dict(project=p["id"],public_use=False) for p in projects],
        customers=[row("C",login_enabled=False,communications_enabled=False)],
        commission_scenarios=[row("Q",project=projects[0]["id"],customer="DND-DEMO-C",state="simulated_only",
                                  currency="CAD",subtotal_cents=2000,tax_cents=260,total_cents=2260)],
        payment_scenarios=[row(key,quote="DND-DEMO-Q",kind="simulated_"+key,cents=cents,external_operation=False)
                           for key,cents in (("deposit",500),("balance",1760))])

class Pilot(unittest.TestCase):
    def test_reopen_and_reconcile(self):
        result=rehearse(fixture())
        self.assertEqual(result["quality_holds"],3)
        self.assertEqual(result["planned_material_cents"],1250)
        self.assertEqual(result["simulated_quote_cents"],2260)
        self.assertFalse(result["retry_writes"] or result["live_import"] or result["stock_changes"])

    def test_rejections(self):
        for group,key,value in [
            ("planned_materials","material","DND-DEMO-M1"),
            ("projects","publish",True),("yield_scenarios","remaining_review",1),
            ("yield_scenarios","release_allowed",True),("customers","communications_enabled",True),
            ("media_requirements","public_use",True),("commission_scenarios","tax_cents",261),
            ("payment_scenarios","cents",501),("payment_scenarios","external_operation",True),
            ("payment_scenarios","quote","DND-DEMO-other"),("payment_scenarios","cents",True)]:
            with self.subTest(group=group,key=key,value=value),self.assertRaises(ValueError):
                data=fixture()
                data[group][0][key]=value
                rehearse(data)

    def test_no_sale_and_no_conflicting_replay(self):
        db=sqlite3.connect(":memory:")
        try:
            db.execute("PRAGMA foreign_keys=ON")
            data=fixture()
            create_fixture(db,data)
            apply_quality(db,data)
            with self.assertRaisesRegex(sqlite3.IntegrityError,"quality_unfit_for_sale"):
                db.execute("""INSERT INTO maker_quality_release_reviews
                    (maker_quality_attempt_id,decision,review_note,reviewed_by_user_id,request_key,payload_sha256)
                    VALUES (1,'approved_for_sale','Synthetic negative test',1,'blocked',?)""",("0"*64,))
            data["yield_scenarios"][0]["remaining_review"]=3
            with self.assertRaises(ValueError):
                apply_quality(db,data)
        finally:
            db.close()

if __name__=="__main__":
    unittest.main()
