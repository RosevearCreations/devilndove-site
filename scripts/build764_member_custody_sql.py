"""Execute actual member custody API SQL on canonical Build 764 test data."""
import re,runpy
from pathlib import Path
root=Path(__file__).resolve().parents[1]
f=runpy.run_path(str(root/'scripts/build764_canonical_ownership.py'))
db=f['db']; one=f['one']; now=f['now']
db.execute('CREATE TABLE payments(order_id INTEGER,payment_status TEXT)')
src=(root/'functions/api/member/creation-passport.js').read_text()
source=re.search(r'const SOURCE=\x60(.*?)\x60;',src,re.S).group(1)
valid='EXISTS(SELECT 1 '+source+' AND p.maker_finished_piece_id=creation_passport_ownership.passport_id AND oi.order_item_id=creation_passport_ownership.original_order_item_id)'
queries=[x.replace('${SOURCE}',source).replace('${VALID}',valid) for x in re.findall(r'db\.prepare\(\x60(.*?)\x60\)',src,re.S)]
assert len(queries)==5
owned,eligible,issue,offer,accept=queries
assert db.execute(owned,(10,)).fetchall()==[]
assert db.execute(owned,(20,)).fetchone()[:2]==(one,2)
assert db.execute(eligible,(10,)).fetchall()==[]
assert db.execute(issue,(one,10)).rowcount==0
h='b'*64
assert db.execute(offer,(h,now+60000,30,one,10,2,now)).rowcount==0
assert db.execute(offer,(h,now+60000,30,one,20,2,now)).rowcount==1
assert db.execute(owned,(20,)).fetchone()[2]==now+60000
assert db.execute(offer,('c'*64,now+90000,10,one,20,2,now)).rowcount==0
revoke=re.search(r'db\.prepare\("(UPDATE creation_passport_ownership SET transfer_hash=NULL.*?)"\)',src).group(1)
assert db.execute(revoke,(one,20,2,now+50000)).rowcount==0
assert db.execute(revoke,(one,10,2,now+60000)).rowcount==0
assert db.execute(revoke,(one,20,2,now+60000)).rowcount==1
assert db.execute(accept,(30,one,30,h,now,2)).rowcount==0
assert db.execute(offer,(h,now+60000,30,one,20,2,now)).rowcount==1
assert db.execute(accept,(10,one,10,h,now,2)).rowcount==0
db.execute("INSERT INTO payments VALUES(40,'partially_refunded')")
assert db.execute(owned,(20,)).fetchall()==[]
assert db.execute(accept,(30,one,30,h,now,2)).rowcount==0
db.execute('DELETE FROM payments') # fixture-only reset
assert db.execute(accept,(30,one,30,h,now,2)).rowcount==1
assert db.execute(accept,(30,one,30,h,now,2)).rowcount==0
assert db.execute(owned,(20,)).fetchall()==[]
assert db.execute(owned,(30,)).fetchone()[:2]==(one,3)
assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
print('BUILD764_MEMBER_CUSTODY_SQL=PASS; exact owner, replay and partial-refund denial')
