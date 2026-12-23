# AIDP Build 423 — Devil n Dove Sysop telemetry source handoff

Devil n Dove exposes `GET /internal/rosevear/sysop/telemetry/v1` only after server-side telemetry enrollment. Build 432 uses a public challenge and a service-owned Ed25519 signing key for this aggregate heartbeat. Private APIs still require their own authentication. The exact source commit is separately bound.

### Current production source check

After a successful Production Pages Deploy, use its independently verified full main commit in a read-only checkout with GitHub Actions read access. Run `DND_EXPECTED_MAIN_SHA="$verified_main_sha" python3 scripts/p1_live_sysop_source_probe.py`. Never copy the expected revision from the live response under test. Without this variable the historical workflow keeps its prior-release reference and diagnostic exit behaviour.

Current mode requires both configured origins to match the expected revision, two distinct signed challenge responses per origin, the producer's 60-second heartbeat contract, no-store and all denial checks. Unavailable original public key evidence also prevents acceptance. A successful result verifies the source only. It grants no receiver enrollment, operational ACK or write authority.

Run `python3 scripts/test_p1_sysop_probe.py` with Node 24 and OpenSSL for offline regression checks. Synthetic challenges and ephemeral keys never leave the local test process tree.

The envelope is non-sensitive aggregate only. Customer/member/order/payment/inventory/media/message/content details do not cross this boundary. Unknown counters remain null. This source may report process heartbeat/restart observations but cannot claim a Windows host boot.

No telemetry response authorizes a product change, publication, message, financial action, restart, recovery or export. Missing enrollment returns NOT_ENROLLED/HOLD. Coordination issue: #970.

## Build 810 — dedicated workshop aggregate evidence (proposed private contract)

The existing signed heartbeat contract and health routes are unchanged. The new
authenticated Admin read-only request is
`GET /api/admin/system-operations-analytics?review=signed-workshop-summary&target=ai-data-platform&challenge=<64 lowercase hex>`.
The approved target identifiers are ai-data-platform, rosevear-comms-hub and
rosevear-ai-hub. Requests must pass original Admin access. The new mode is OFF
unless separately enabled and enrolled with the source-owned
ROSEVEAR_WORKSHOP_SUMMARY_PRIVATE_KEY_PEM and the exact Pages source commit.
Do not reuse a health signer or put signing material in GitHub, logs or chat.

The signed envelope is sorted-key compact JSON, Ed25519 lowercase hex, one
recipient, challenge and event UUID, a 60-second validity window, and only
bounded workshop counts and per-source coverage. It contains no names,
record identifiers, prices, customer messages, media, or action authority.
Zero is a sampled count, not a global count. No sender or receiver write is
performed by the API. A repeated challenge must be rejected atomically at
actual receiver admission; source signing does not establish replay custody.

The pure receipt verifier in operationsAnalytics.js requires expected source
event ID, revision, digest, challenge and issuance time from an independent
original record, not the received bundle. A receipt from the target and a
readback claim from a different master must use separately enrolled,
time-valid, nonrevoked Ed25519 SPKI pins and correlate to the exact summary,
receipt and committed record digests. The verifier reports correlated signed
claims only. It does not prove a physical database read, durable replay
claim, live receiver installation or operational ACK. The three master
applications' existing trust probes and field-evidence contracts are not
substitutes. Actual admission, committed readback, replay and receiver
enrollment require counterpart-authorized private runtime validation.

Regression tests use generated ephemeral keys, no live transport. Build 810
software acceptance and signed original live exchange are separate milestones.
