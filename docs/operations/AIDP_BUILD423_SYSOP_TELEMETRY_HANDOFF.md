# AIDP Build 423 — Devil n Dove Sysop telemetry source handoff

Devil n Dove exposes `GET /internal/rosevear/sysop/telemetry/v1` only after server-side telemetry enrollment. Required secrets are the read token and service-owned Ed25519 private key; the exact source commit is separately configured/bound.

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
