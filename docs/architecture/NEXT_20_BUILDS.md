# Devil n Dove — Rolling roadmap after Build 792

Updated 2026-12-13. Builds 793–811 are production software releases; exact main 4ce2c5496f912fbe1e7cf715fa68f307e62dd22f, Production Pages 49136847420. Build 812 verified live GREEN at main 85cc13e94296225b8595dd65e56b4a15075eaaf1, Pages 49151902317. Build 813 is authorized. The previous roadmap is preserved in [the November queue](ARCHIVED_NEXT_20_BUILDS_742_755.md).

## Rolling build history and proposals — 793–812

Rows 793–812 are verified production software releases. Address existing draft branches and source gaps first; consolidate overlapping work when practical, retain original evidence and never fabricate operational acceptance.

| Build | Proposed work | Acceptance focus |
| --- | --- | --- |
| 793 | Workshop Audit Exception Repair & Receipt Custody | Independent, idempotent correction of missing audit rows, retaining original receipts and explicit provenance. |
| 794 | Workshop Recovery Rehearsal & Backup Freshness | Authorized isolated D1 restore, freshness and measured recovery duration; no live overwrite. |
| 795 | Workshop Media Backup & Restoration Evidence | Verify isolated R2/media copy completeness and original file fingerprints. |
| 796 | Workshop Project Dashboard & Portfolio Reporting | Cross-project bounded totals with completeness and unit-aware interpretation. |
| 797 | Workshop Cost and Inventory Ledger Reconciliation | Original postings, reversals, units, supplier lot and financial evidence. |
| 798 | Commission Quote, Deposit & Change Order Journey | Customer-side rehearsal with versioned approval, cancellations and no live charges. |
| 799 | Commission Schedule, Capacity & Customer Promise Review | Conflicts, resource availability, deadline uncertainty and original approvals. |
| 800 | Workshop Inventory Receiving & Material Identity | Reconcile open Build 768 work, unit and source provenance. |
| 801 | Workshop Scrap, Yield & Reusable Material Recovery | Reconcile open Build 770 work without duplicate stock adjustments. |
| 802 | Workshop Accessible Focus, Resume & Mobile Continuity | Reconcile open Build 769 and original-device usability, no fabricated signoff. |
| 803 | Workshop Repeat-Project Discovery & Recipe Adoption | Reconcile Build 766 and verify real inventory/work instructions. |
| 804 | Creation Passport & Privacy-Safe Ownership Transfer | Reconcile Build 764, one-use token, consent and private access. |
| 805 | Supplier & Tool Purchase Review | Reconcile Build 772, source evidence, affiliate disclosure and lifecycle. |
| 806 | Review-First Content Reuse & Publication Workflow | Reconcile Build 771, permissions and explicit owner approval. |
| 807 | Dovlin Collectors Club & Original Art Readiness | Reconcile Builds 742/773, real approved art, rights and sellable stock boundaries. |
| 808 | Customer Checkout, Tax & Fulfilment Acceptance | Rehearsal across phone/tablet/desktop; real payment only with separate authority. |
| 809 | Workshop Management Review & Operational Exceptions | Surface unresolved quality, financial and fulfilment evidence without false closure. |
| 810 | Signed Seven-App Workshop Summary & Receiver Evidence | Aggregate-only source-owned telemetry; no unverified receiver claims. |
| 811 | Workshop Security, Privacy & Accessibility Acceptance | Role, session, mobile, source isolation and consent negatives. |
| 812 | Full Maker Journey Rehearsal & Next Roadmap | Measured original and fixture results separately; update actual backlog. |

## Queue accounting

- Current candidate: **812 — Full Maker Journey Rehearsal & Next Roadmap** (last row of the retained 793–812 history; now verified production GREEN, exact main 85cc13e94296225b8595dd65e56b4a15075eaaf1, Pages 49151902317).
- Future proposals: **0** within the retained 793–812 history. Zero preceding numbered production backlog.
- New queue: 813 is active; 814 is separately authorized; 815–836 are proposals, not automatically authorized releases.
- Prior open drafts for 764, 766, 768–769 must be reconciled against actual current source; not assumed completed or additional distinct numbered releases. Other historical PRs also require individual disposition.
- Software release GREEN requires exact-head Development and Production deployment evidence. Physical workshop, signed peer, provider and real disaster-recovery acceptance require separately observed originals.

## Proposed next roadmap — 813–836

Subject to owner authorization. Prioritize outstanding original evidence and do not equate software release with live operational acceptance.

- 813 — Release evidence and historical PR reconciliation
- 814 — Original workshop role and session acceptance
- 815 — Keyboard, mobile and Firefox acceptance
- 816 — Owner-controlled D1 backup and isolated restore
- 817 — R2 media backup and fingerprint recovery
- 818 — Workshop project setup and guided maker workflow
- 819 — Material receiving, lot and unit reconciliation
- 820 — Resource scheduling and calibration evidence
- 821 — Quality, rework and scrap evidence
- 822 — Commission quote and change approval usability
- 823 — Customer checkout and Canadian tax configuration
- 824 — Payment provider and refund reconciliation
- 825 — Gift-card balance and tender integrity
- 826 — Fulfilment and customer delivery evidence
- 827 — Creation Passport and aftercare usability
- 828 — Supplier and tool purchase evidence
- 829 — Original Dovlin art and rights comparison
- 830 — Content consent and publication rehearsal
- 831 — Source-owned signed workshop receiver admission
- 832 — Independent committed receiver readback and replay
- 833 — Cross-app incident and recovery handoff
- 834 — Workshop reporting and accounting reconciliation
- 835 — Performance, accessibility and privacy regression
- 836 — Full operational acceptance and next roadmap

## Build 813 — historical PR disposition register (2026-12-13)

Exact comparison base: dev 87c7549a366d853c6dc00326948fdbb252bcd932. All six historical branches diverged; none is safe to merge wholesale. Keep original evidence until exact equivalence and any unique changes have been reviewed. This is a disposition register, not closure of production, physical, or provider evidence.

| PR | Ahead / behind | Current evidence | Disposition |
| --- | --- | --- | --- |
| #1047 | 5 / 272 | Current maker-workbench HTML has flexible controls; JS uses Build802 resume/focus policy. | Supersession candidate; compare remaining unique tests, retain original-device acceptance. |
| #1045 | 4 / 272 | Current project-bom.js contains screenRepeatMaterials and Build803 approved repeat recipe query. | Supersession candidate; compare workflow and tests, do not reopen manual work. |
| #1044 | 26 / 272 | Current member endpoint has consent/version transfer guards, Build804; Build811 expiry. | Supersession candidate; compare exact migration0059, canonical tests and private/public scope before close. |
| #985 | 2 / 566 | Current asset_manifest.json exists; old draft only original archive provenance. | Retain archive SHA and original fidelity/rights comparison; no binary re-upload without missing-file proof. |
| #840 | 23 / 1503 | Unique socialRecall851.mjs and admin social-recall-witness-851.js not present at comparison base. | Retain unique source; review port into current consent/receiver authority separately, no unapproved provider send. |
| #377 | 1 / 5006 | Current manifest lists canonical0026 workstation membership migration. | Verify actual D1 schema and migration readback; no live restore or stale manifest merge. |

Owner work is focused on real workshop/browser acceptance, original artwork decisions, provider approval when required, and genuine usability feedback. Do not repeat owner-attested MFA/computer validation (AIDP #1119). Engineering owns CI, import reconciliation, keys and nonsecret evidence, and private receiver integration. Keep original backups intact; rehearse recovery on an isolated copy, never replace current live data with an old snapshot.

## Approved parallel queue — production capacity and printing, 26 December 2026

[Owner scope, dependencies and acceptance checklist #1173](https://github.com/RosevearCreations/devilndove-site/issues/1173) extends [Maker’s Shop #1041](https://github.com/RosevearCreations/devilndove-site/issues/1041). This authorization covers the printing work below. It does not renumber or authorize unrelated proposals. Preserve incident #1135 priority. Advance independent work while live dependencies are missing.

| ID | Deliverable | Existing work to extend |
| --- | --- | --- |
| POD-001 | Supplier model and four manufacturing modes | 805, 818–822, 828 |
| POD-002 | Read-only Printify custom shop connection | 001, existing server secrets |
| POD-003 | Selected provider, variant and shipping sync | 002, 828 |
| POD-004 | Artwork placement, originals and mockups | 003, 817, 829–830 |
| POD-005 | CAD margin, fees, tax, FX and settlement cash | 003, 823–824, 834 |
| POD-006 | Workshop Availability and qualified overflow | 001, 003, 005, 820–822 |
| POD-007 | Mixed cart and native checkout | 004–006, 808, 823–826 |
| POD-008 | Authorized fulfilment, tracking and reconciliation | 007, 826, 831–833 |
| POD-009 | Custom Printing Studio | 004, 007, 815, 835 |
| POD-010 | Private merchandise for all 24 Dovlins | 004, 009, #987, 829–830 |
| POD-011 | Manufacturing dashboard and exceptions | 001 onward, 809, 826, 834 |
| POD-012 | Security, failure recovery and release acceptance | preceding items, 835–836 |

Three-digit dependencies refer to the POD lane when zero-prefixed. Reuse the existing checkout-prepare-payment handler and order-fulfillment-workflow projection. No second cart, customer account or payment ledger. Keep current shop defaults unchanged. Only approved hybrid lines can overflow on matching design, variant, quantity, quality, destination, delivery and price. Freeze accepted terms at checkout. A proposed change requires separate review.

### Start safely

Run `node --test scripts/pod-printing.test.mjs` as part of Build 812. These are isolated planning and read-only adapter contracts with injected fixtures. Neither a production route nor durable order storage exists in this increment. Reconcile order and line references, immutable quote revisions and approval history with real order records before any dispatch. A simulation never proves a sale, supplier connection or production capacity.

For the [single-merchant Printify API](https://developers.printify.com/), the owner already has an account. No token is needed for tests. When a protected server binding is ready, select a dedicated custom integration shop, keep production approval manual, and generate a scoped personal access token under My Profile → Connections. Start with shops.read, add catalog.read for selected blueprints and variants and print_providers.read for provider directory reads. Do not request write, publishing, order or upload scopes during discovery. Enter the token directly as an encrypted PRINTIFY_API_TOKEN secret in the authorized isolated Cloudflare Pages environment. Set PRINTIFY_SHOP_ID to the selected numeric ID. Never use a shared untrusted preview, public variables, browser storage, chat, Git or logs. Keep production unbound. Record expiry and rotate before one year or immediately if compromised. Validate the exact shop and custom_integration channel. Never silently choose the first account shop.

No automatic publishing, paid plan, live supplier order, charge, external artwork transfer or Dovlin release. All customer interactions stay with Devil n Dove. Maintain the disabled sender and independent receiver requirements. Future providers are capability options, not live commitments.
