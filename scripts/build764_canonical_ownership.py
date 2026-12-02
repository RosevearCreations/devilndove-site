"""Build 764 real canonical DDL against the existing serialized sale regression fixture."""
from pathlib import Path
import runpy
root=Path(__file__).resolve().parents[1]
fixture=runpy.run_path(str(root/'scripts/release467_build450_finished_pieces_sql_regression.py'))
db=fixture['db']; one=fixture['one']; two=fixture['two']; reject=fixture['reject']
db.executescript("""
ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
INSERT INTO users(user_id) VALUES(10),(20),(30);
ALTER TABLE orders ADD COLUMN user_id INTEGER REFERENCES users(user_id);
UPDATE orders SET user_id=10 WHERE order_id=40;
""")
db.executescript((root/'migrations/canonical/0059_release467_creation_passport_ownership.sql').read_text())
issue='INSERT INTO creation_passport_ownership(passport_id,original_order_item_id,owner_user_id) VALUES(?,?,?)'
reject('paid but not fulfilled',issue,(one,400,10))
db.execute("UPDATE orders SET order_status='fulfilled' WHERE order_id=40")
reject('wrong original owner',issue,(one,400,20))
reject('wrong serial',issue,(two,400,10))
db.execute(issue,(one,400,10))
reject('duplicate passport',issue,(one,400,10))
reject('direct owner reassignment','UPDATE creation_passport_ownership SET owner_user_id=20,owner_version=2 WHERE passport_id=?',(one,))
offer='UPDATE creation_passport_ownership SET transfer_hash=?,transfer_expires_ms=?,transfer_recipient_user_id=? WHERE passport_id=? AND owner_user_id=10 AND owner_version=1'
now=db.execute("SELECT CAST(strftime('%s','now') AS INTEGER)*1000").fetchone()[0]
h='a'*64
reject('missing recipient',offer,(h,now+60000,None,one))
reject('expired offer',offer,(h,now-1,20,one))
db.execute(offer,(h,now+60000,20,one))
accept="""UPDATE creation_passport_ownership SET owner_user_id=?,owner_version=owner_version+1,transfer_hash=NULL,transfer_expires_ms=NULL,transfer_recipient_user_id=NULL WHERE passport_id=? AND transfer_hash=? AND transfer_recipient_user_id=? AND transfer_expires_ms>? AND owner_version=?"""
assert db.execute(accept,(30,one,h,30,now,1)).rowcount==0
assert db.execute(accept,(20,one,h,20,now,1)).rowcount==1
assert db.execute(accept,(20,one,h,20,now,1)).rowcount==0
assert db.execute('SELECT owner_user_id,owner_version,transfer_hash FROM creation_passport_ownership').fetchall()==[(20,2,None)]
assert db.execute('SELECT previous_owner_user_id,owner_user_id FROM creation_passport_ownership_history').fetchall()==[(10,20)]
reject('immutable history','DELETE FROM creation_passport_ownership_history')
assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
print('BUILD764_CANONICAL_OWNERSHIP=PASS; exact fulfilled order, current owner, single-use transfer and immutable history')
