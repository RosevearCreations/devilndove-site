-- Candidate schema, isolated acceptance only; not installed in live D1.
CREATE TABLE creation_passport_ownership (
 passport_id INTEGER PRIMARY KEY,
 owner_user_id INTEGER NOT NULL CHECK(owner_user_id>0),
 owner_version INTEGER NOT NULL DEFAULT 1 CHECK(owner_version>0),
 transfer_hash TEXT UNIQUE CHECK(transfer_hash IS NULL OR length(transfer_hash)=64),
 transfer_expires_ms INTEGER,
 transfer_recipient_user_id INTEGER,
 CHECK ((transfer_hash IS NULL AND transfer_expires_ms IS NULL AND transfer_recipient_user_id IS NULL) OR
 (transfer_hash IS NOT NULL AND transfer_expires_ms IS NOT NULL AND transfer_recipient_user_id IS NOT NULL AND transfer_recipient_user_id>0 AND transfer_recipient_user_id<>owner_user_id))
);
CREATE TABLE creation_passport_ownership_history (
 passport_id INTEGER NOT NULL REFERENCES creation_passport_ownership(passport_id),
 owner_version INTEGER NOT NULL,
 previous_owner_user_id INTEGER NOT NULL,
 owner_user_id INTEGER NOT NULL,
 PRIMARY KEY(passport_id,owner_version)
);
CREATE TRIGGER passport_transfer_history AFTER UPDATE OF owner_user_id ON creation_passport_ownership
WHEN OLD.owner_user_id<>NEW.owner_user_id
BEGIN
 SELECT CASE WHEN NEW.owner_version<>OLD.owner_version+1 OR OLD.transfer_hash IS NULL OR NEW.transfer_hash IS NOT NULL OR NEW.owner_user_id<>OLD.transfer_recipient_user_id THEN RAISE(ABORT,'invalid ownership transition') END;
 INSERT INTO creation_passport_ownership_history VALUES(NEW.passport_id,NEW.owner_version,OLD.owner_user_id,NEW.owner_user_id);
END;
