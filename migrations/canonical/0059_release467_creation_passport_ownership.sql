-- Build 764: canonical passport ownership for existing serialized, fulfilled purchases.
-- No stock, order, payment, media or publication changes. Guest ownership remains HOLD.
CREATE TABLE IF NOT EXISTS creation_passport_ownership (
 passport_id INTEGER PRIMARY KEY REFERENCES maker_finished_pieces(maker_finished_piece_id) ON DELETE RESTRICT,
 original_order_item_id INTEGER NOT NULL UNIQUE REFERENCES order_items(order_item_id) ON DELETE RESTRICT,
 owner_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
 owner_version INTEGER NOT NULL DEFAULT 1 CHECK(owner_version>=1),
 transfer_hash TEXT UNIQUE CHECK(transfer_hash IS NULL OR (length(transfer_hash)=64 AND transfer_hash NOT GLOB '*[^0-9a-f]*')),
 transfer_expires_ms INTEGER,
 transfer_recipient_user_id INTEGER REFERENCES users(user_id) ON DELETE RESTRICT,
 CHECK((transfer_hash IS NULL AND transfer_expires_ms IS NULL AND transfer_recipient_user_id IS NULL) OR
 (transfer_hash IS NOT NULL AND transfer_expires_ms IS NOT NULL AND transfer_recipient_user_id IS NOT NULL AND transfer_recipient_user_id<>owner_user_id))
);
CREATE TABLE IF NOT EXISTS creation_passport_ownership_history (
 passport_id INTEGER NOT NULL REFERENCES creation_passport_ownership(passport_id) ON DELETE RESTRICT,
 owner_version INTEGER NOT NULL,
 previous_owner_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
 owner_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(passport_id,owner_version)
);
CREATE TRIGGER IF NOT EXISTS trg_passport764_issue BEFORE INSERT ON creation_passport_ownership BEGIN
 SELECT RAISE(ABORT,'passport_initial_state') WHERE NEW.owner_version<>1 OR NEW.transfer_hash IS NOT NULL;
 SELECT RAISE(ABORT,'passport_original_purchase_required') WHERE NOT EXISTS(
 SELECT 1 FROM maker_finished_pieces p
 JOIN maker_finished_piece_claims c ON c.maker_finished_piece_id=p.maker_finished_piece_id
 JOIN order_items oi ON oi.order_item_id=c.order_item_id AND oi.product_id=p.product_id AND oi.quantity=1
 JOIN orders o ON o.order_id=oi.order_id
 JOIN users u ON u.user_id=o.user_id
 JOIN maker_quality_attempts a ON a.maker_quality_attempt_id=p.maker_quality_attempt_id
 WHERE p.maker_finished_piece_id=NEW.passport_id AND oi.order_item_id=NEW.original_order_item_id
 AND c.action='sold' AND c.maker_finished_piece_claim_id=(SELECT MAX(x.maker_finished_piece_claim_id) FROM maker_finished_piece_claims x WHERE x.maker_finished_piece_id=p.maker_finished_piece_id)
 AND o.user_id=NEW.owner_user_id AND u.is_active=1 AND LOWER(COALESCE(u.role,''))='member'
 AND LOWER(COALESCE(o.order_status,''))='fulfilled' AND LOWER(COALESCE(o.payment_status,'')) IN ('paid','succeeded','completed','captured')
 AND a.safety_state='safe' AND (SELECT decision FROM maker_quality_release_reviews r WHERE r.maker_quality_attempt_id=a.maker_quality_attempt_id ORDER BY maker_quality_release_review_id DESC LIMIT 1)='approved_for_sale');
END;
CREATE TRIGGER IF NOT EXISTS trg_passport764_update BEFORE UPDATE ON creation_passport_ownership BEGIN
 SELECT RAISE(ABORT,'passport_source_immutable') WHERE NEW.passport_id<>OLD.passport_id OR NEW.original_order_item_id<>OLD.original_order_item_id;
 SELECT RAISE(ABORT,'passport_invalid_transfer_offer') WHERE NEW.transfer_hash IS NOT NULL AND
 (NEW.transfer_expires_ms<=CAST(strftime('%s','now') AS INTEGER)*1000 OR NEW.transfer_expires_ms>CAST(strftime('%s','now') AS INTEGER)*1000+86401000 OR NOT EXISTS(SELECT 1 FROM users u WHERE u.user_id=NEW.transfer_recipient_user_id AND u.is_active=1 AND LOWER(COALESCE(u.role,''))='member'));
 SELECT RAISE(ABORT,'passport_invalid_owner_transition') WHERE NEW.owner_user_id<>OLD.owner_user_id AND
 (NEW.owner_version<>OLD.owner_version+1 OR OLD.transfer_hash IS NULL OR OLD.transfer_expires_ms<=CAST(strftime('%s','now') AS INTEGER)*1000 OR NEW.transfer_hash IS NOT NULL OR NEW.owner_user_id<>OLD.transfer_recipient_user_id OR NOT EXISTS(SELECT 1 FROM users u WHERE u.user_id=NEW.owner_user_id AND u.is_active=1 AND LOWER(COALESCE(u.role,''))='member'));
 SELECT RAISE(ABORT,'passport_invalid_version') WHERE NEW.owner_user_id=OLD.owner_user_id AND NEW.owner_version<>OLD.owner_version;
END;
CREATE TRIGGER IF NOT EXISTS trg_passport764_history AFTER UPDATE OF owner_user_id ON creation_passport_ownership WHEN NEW.owner_user_id<>OLD.owner_user_id BEGIN
 INSERT INTO creation_passport_ownership_history(passport_id,owner_version,previous_owner_user_id,owner_user_id) VALUES(NEW.passport_id,NEW.owner_version,OLD.owner_user_id,NEW.owner_user_id);
END;
CREATE TRIGGER IF NOT EXISTS trg_passport764_no_delete BEFORE DELETE ON creation_passport_ownership BEGIN SELECT RAISE(ABORT,'passport_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS trg_passport764_history_no_update BEFORE UPDATE ON creation_passport_ownership_history BEGIN SELECT RAISE(ABORT,'passport_history_immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_passport764_history_no_delete BEFORE DELETE ON creation_passport_ownership_history BEGIN SELECT RAISE(ABORT,'passport_history_immutable'); END;
PRAGMA foreign_key_check;
