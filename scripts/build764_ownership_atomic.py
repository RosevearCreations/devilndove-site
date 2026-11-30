from pathlib import Path
import sqlite3
db=sqlite3.connect(':memory:')
db.executescript(Path(__file__).with_name('build764_ownership_atomic.sql').read_text())
db.execute('INSERT INTO creation_passport_ownership(passport_id,owner_user_id) VALUES(1,10)')
h='a'*64
try:
 db.execute('UPDATE creation_passport_ownership SET transfer_hash=?,transfer_expires_ms=2000 WHERE passport_id=1',(h,))
except sqlite3.IntegrityError:
 pass
else:
 raise AssertionError('NULL recipient must fail closed')
db.execute('UPDATE creation_passport_ownership SET transfer_hash=?,transfer_expires_ms=2000,transfer_recipient_user_id=20 WHERE passport_id=1 AND owner_user_id=10 AND owner_version=1',(h,))
sql="""UPDATE creation_passport_ownership SET owner_user_id=?,owner_version=owner_version+1,transfer_hash=NULL,transfer_expires_ms=NULL,transfer_recipient_user_id=NULL WHERE passport_id=? AND transfer_hash=? AND transfer_recipient_user_id=? AND transfer_expires_ms>? AND owner_version=?"""
for args in [(30,1,h,30,1000,1),(20,1,h,20,2000,1),(20,1,h,20,1000,2),(20,2,h,20,1000,1)]:
 assert db.execute(sql,args).rowcount==0
assert db.execute(sql,(20,1,h,20,1000,1)).rowcount==1
assert db.execute(sql,(20,1,h,20,1000,1)).rowcount==0
assert db.execute('SELECT * FROM creation_passport_ownership_history').fetchall()==[(1,2,10,20)]
assert db.execute('SELECT owner_user_id,owner_version,transfer_hash FROM creation_passport_ownership').fetchone()==(20,2,None)
print('Build 764 isolated atomic transfer and replay contract PASS')
