# Workshop overflow review

This local tool supports [the printing queue](https://github.com/RosevearCreations/devilndove-site/issues/1173) before checkout. It reads a selected variant snapshot, a workshop capacity figure and supplier estimates. It cannot reserve stock, send artwork, create orders or publish a product.

Run `node --test scripts/pod-printing.test.mjs` for the offline examples. To evaluate a private planning file, run `node scripts/pod-capacity-review.mjs < review.json` from the repository root. Keep real planning files outside Git. Use only product references, aggregate costs and destination regions. Do not include addresses, credentials, customer identities or artwork.

## Input

- `line` holds the native product ID, variant, design revision, destination, quantity, four-mode policy and retail unit price in CAD cents. Use QUOTE stage only. Private products and unapproved substitutions remain on hold.
- `workshop` contains the availability switch and remaining quantity. Evaluate one whole line at a time. This tool does not split jobs or decrement capacity between independent reviews.
- `snapshot` must represent a complete, recent read for one shop, blueprint and print provider. Use the normalized variants from the read-only Printify adapter. Supply a nonempty list of selected numeric variant IDs. Dates are UTC milliseconds. An incomplete read must never retire a product.
- `previous` optionally holds the last returned rows for that scope. Save those rows locally for comparison. The same snapshot is repeatable. Changed titles and removed options advance the revision and require review.
- `quotes` use exact staged keys and revisions. See the synthetic batch and tests in [pod-printing.test.mjs](../../scripts/pod-printing.test.mjs). Approvals are simulated inputs here. The future Admin integration must derive them from authenticated evidence and verify the account, merchant SKU, artwork rights, quality and real stock independently.

## Result

Retail excludes collected tax. Costs include production per unit, supplier freight and supplier tax for the line, plus CAD handling, packaging and processing. Enter Canadian or US cents. For USD, provide a dated rate in millionths of a Canadian dollar per US dollar. The one-day freshness window and 500 selected variant limit are conservative planning defaults. Fees and converted costs round up to the next cent. Minimum profit applies to the line and margin uses basis points. Enter the funds available to pay this supplier independently of unsettled customer payments.

Treat HOLD as a request to review the input or find another qualified option. PRINT_ON_DEMAND is a suggestion only. Inspect the selected key, cash gap and economics before making any decision. If a snapshot or quote fails validation, the command exits with an error and produces no recommendation. Never treat an offline result as authorization to send a job.

## POD-004 artwork evidence

Each quote now requires artwork metadata for an external recommendation. See the synthetic art fixture in scripts/pod-printing.test.mjs. Missing evidence still permits cost review and in-house capacity. The estimates report the reason for a hold.

Use a private immutable original, an authorized derivative and an independently approved mockup. Record distinct lowercase SHA-256 digests. Match the selected variant key and revision, local product, variant and design revision. Use the provider template digest and position. Dimensions and top-left offsets are whole pixels at template resolution. An exact fit is allowed. Pre-render transformations into the derivative before review. Any change to coordinates, dimensions, template or derivative requires matching proof.

This offline check compares supplied records only. It cannot authenticate approvals or file contents. Never include files, URLs or secrets. A MATCHED result grants no upload, publication, transfer or dispatch authority.

## Admin comparison and selected catalogue reads

Open Admin → Workshop capacity & Printify. Load the synthetic mug example, change available units, pause production or exclude Printify from the comparison. Download the example for the current input shape. Open a local JSON plan to compare alternatives. Inputs remain in browser memory. Prices, capacity and switches are estimates for this tab only. They are never written to orders or stock.

An active admin session is required to read configuration status. Configuration status shows presence flags. With reads enabled, the page automatically checks the shop and displays its verified numeric ID. Keep PRINTIFY_READ_ENABLED unset until an approved scoped read token is stored as the server secret PRINTIFY_API_TOKEN and PRINTIFY_SHOP_NAME identifies one custom integration. Matching ignores case and extra whitespace. Set PRINTIFY_SHOP_ID to pin an ID or disambiguate duplicate names. When both values are set, both must match. Discovery requires shops.read. Selected variants also require catalog.read. No IDs are saved by discovery. Record expiry in the private credential manager, rotate before expiry, verify the replacement and revoke the retired credential. Never put tokens in planning files, tickets or browser fields.

With PRINTIFY_READ_ENABLED set to true, Check selection verifies the configured shop then reads a single provider catalogue, showing only the selected IDs (maximum 50). Missing variants stay on hold. This lookup does not replace reviewed quotes, save a catalogue or establish prices, shipping or approval. Remove the flag to disable reads immediately on the next deployment. There is no order or artwork transfer endpoint here.

Run node --test scripts/pod-*.test.mjs with Node 22.18+ or 24. These tests use fake transport and sessions.


## Private studio and split shipping

Open Admin → Workshop capacity. Choose a design or enter a design ID, give it a revision such as r1 and tick the products. Review the selections before saving. Load a saved revision to check it. For changes enter a new revision, copy the previous selections and review again. Retry failed items with unchanged inputs. Successful drafts are retained. A conflict needs a fresh revision.

Browse Printify reads product templates, providers and variants. Sync selected variants records only the selection and recent changes for private planning. Treat shipping as an estimate and check stock, currency and the exact destination before approval. Drafts are references and estimates. No artwork upload, supplier submission or publication occurs.

In Split shipping rehearsal, check the synthetic order. The two parcels should show CAD 6 and CAD 9 shipping, CAD 93 due after credit and one uncertain shipment. Edit the sample to test delays, split quantities or duplicate events. Use only TEST- IDs. Resolve uncertain events with confirmed, failed or cancelled. Editing clears the report. No order, tracking event or payment is sent or stored. Refresh to reset.

## Artwork and cost review

Save a product with an area, unit cost and retail price excluding tax. Enter its design ID and revision, select the saved product under Artwork and cost review and open it. Choose the actual PNG to print, up to 12 MiB and 24 megapixels. The file stays on this device. Keep your original and the approved supplier template separately. Enter the template dimensions at print resolution. Artwork uses the saved left and top offsets without resizing. Check the preview for clipped wings, wrong eyes, white backgrounds and colour mismatches. A fit check cannot establish image quality or rights.

Enter all batch charges in CAD. Include any currency conversion and supplier taxes in your cost estimates. Collected tax affects processing fees but does not count as revenue. The review stores a fingerprint, dimensions, placement, amounts, operator, time and any holds. Open the same product to read it again. For changes use a new revision. Historical reviews do not reserve workshop capacity or authorize production. Confirm current supplier terms, exchange rates, funds and delivery before any commitment. No supplier transfer is available.

## Saved products

Choose Find saved products for an alphabetical page of up to twelve private entries. Narrow the list by design prefix or use Next 12. Counts apply only to the displayed page. Awaiting review means no private cost review has been recorded. Held means a review recorded an exception. Reviewed privately is a historical estimate only. View saved details checks the current catalogue reference without changing any unsaved work. Use the listed design ID and revision in the studio to load or copy the batch. Refresh the list after saving.

## Shared workshop limits

Select a workshop product and read its current capacity. Enter a whole number of units and save. Tick Pause this product to flag subsequent reviews for that product across all designs. To resume, read again, check available units, clear the pause and save. The last 20 changes are retained. If another operator changed the setting, reload before editing. A saved review remains historical. Reopen it to see changed capacity warnings. Limits are planning inputs only and do not decrement, change checkout or send any job.

## Check an existing order

Use the internal numeric ID from Orders. This read-only check compares at most 100 lines, totals after credits, payment status, order stage and most recent history. Resolve missing records, larger orders, zero balances and any exceptions in Orders. A matching total is not proof of settled funds, stock, routing or supplier approval.

## Match a reviewed product and order line

Use the design and revision at the top of Workshop capacity, then select the reviewed product in Match artwork to a store product. Read match shows the saved link. For a new match use the numeric store product ID and exact SKU. Choose the original (up to 32 MiB) and the PNG used in the saved review. Only file fingerprints are recorded. Keep both files privately. The fingerprint confirms the reviewed file, not rights, visual identity or derivation. Inspect both files and confirm rights before recording. New artwork, products or prices need a fresh revision.

Compare order line uses the internal order ID and line ID, available from Check an existing order. Confirm SKU, units, price and route. Saving a snapshot creates one private planning record for the line. Recheck the line to see subsequent holds. Only paid, reconciled workshop lines with a review under 24 hours old and unchanged capacity qualify. Supplier fulfilment stays disabled. A snapshot never edits the order, reserves stock or authorizes dispatch.

## Private workshop tracking

Enter the order and line IDs of a saved snapshot and read its history. Start each parcel with Planned. Record its unit count and use the same parcel code and quantity throughout. Assign a fresh event ID to each observation. If a save is uncertain, read history first. Reuse the ID only for an identical retry. The list preserves up to 250 observations per line. Once full, use manual review. Avoid personal information.

Use Uncertain when shipment is unclear. Confirm unshipped or record verified shipment with its tracking number. Do not send a second parcel while uncertain. Cancelled parcels release their planned units. Failed and returned parcels stay allocated for separate investigation. Mark delivery problems and record their resolution, delivery or return. A private observation is not carrier evidence. No carrier lookup, automatic supplier submission, native order-status change, refund or notification occurs.

## Personalize a print copy

Choose the original PNG in Personalize a print copy. Select the product before adjusting its text position. Enter one short line, check the colour, preview and download the new transparent-capable PNG. Product presets are starting positions only. Check edges, lettering and design features yourself. Keep the downloaded file private and clear the lettering when finished. Use the downloaded copy in Artwork and cost review and keep the original for the product match. Reuse the exact downloaded file because typefaces may render differently on other devices. This editor is local to Admin and does not accept public uploads.

## Private artwork archive and rights review

After recording a product match, choose the same design, revision and product and read the archive. Select your own trusted files. Store each separately and read again after any interruption. The archive checks the recorded SHA-256 and uses create-only writes under private-print/v1 in the private media binding. This prevents replacement through the studio. It is not a bucket retention lock. Keep independent backups. Missing storage or a checksum error requires investigation. No supplier receives a file.

An administrator who neither recorded the match nor stored either file can download both copies, inspect them, check usage rights and select both inspected files for confirmation. Downloads are inert .bin attachments. Restore only known trusted extensions. A hold blocks new private line snapshots and forward tracking entries. It does not recall shipments. Read again for changed decisions. The private log holds 100 decisions per product revision. Start a new revision for changed designs. Planning without a decision never authorizes production.

## Workshop exceptions and refund review

Read workshop lines for all snapshots or enter the exact order number. Each page shows up to four lines in identifier order. Counts apply to the displayed page. Check order and parcel history separately. Select a reason and open a review to flag a line. The next tracking check will hold new planned, cleared and shipped entries. You can still record a return or other observed outcome.

Flag for refund review records a private reminder only. Verify the amount, authorization and payment history in Orders separately. Close review records that investigation is complete. It never confirms or issues payment. A concurrent change requires a reload. A line retains up to 100 decisions. Only the administrator audit record stores the actor. No contact or shipment data is copied into the review log.

## Prepayment production plan

Read a reconciled pending order. The saved order owns the balance, credit, tax, lines and shipping charge. Allocate exactly that shipping charge across all physical lines, with a proposed delivery date. Digital lines have zero shipping and no date. Choose the existing store workflow or a matched workshop print revision (design.revision.type). For a workshop line the recorded quote must cover the exact price, quantity and shipping allocation, the artwork rights must have a separate approval, and shared capacity must cover all workshop lines in the plan. Supplier routing is unavailable here.

Review then record the private plan. The record is write-once and expires after 24 hours. Existing orders without such a record use the existing payment path. The development Stripe/PayPal handoff rechecks any recorded plan, native order, exact lines and current workshop evidence. A changed or expired plan holds the handoff for review. It does not modify a payment, reserve capacity, promise a delivery date to the customer or activate Printify. Review and replace the pending order through the normal checkout process if the private plan cannot be honored. The production remote provider gate remains unchanged.

## Supplier funding review

Use a reconciled paid order and up to four mapped Printify lines. Obtain a fresh supplier unit quote, any supplier tax and a current FX rate. Enter amounts in the saved Canadian shipping profile's currency. For USD enter CAD per USD, for CAD enter 1. The estimate uses that saved first/additional item shipping, converts and rounds up to CAD, includes processing, packaging and handling, and checks the exact saved print cost and minimum margin. A different supplier total requires a fresh product revision. The shipping and tax allocations may not exceed the native order amounts.

Declare the funds available specifically for this order, not funds expected from an unsettled payment. Estimate first and record only if the declared funds cover the combined supplier quote. A different administrator must independently confirm the proposal and current evidence. Place a hold whenever the information becomes uncertain. Expired or held proposals can be replaced, retaining previous revisions and decisions. A quote/FX timestamp represents the operator's observation, not independent provider evidence. This check is private and limited to the selected lines. It cannot verify a bank balance, allocate global cash, debit a payment, contact a supplier, release artwork, reserve stock or authorize fulfilment. Keep external fulfilment disabled until independently verified and explicitly enabled.

Read recorded funding reviews to browse a private, four-order page of recorded amounts, approval states and expiry flags. This is a historical summary, not a reconciliation of bank funds or a global cash allocation. Recheck an individual order from the list for current proof, rights, payment and supplier evidence before any decision. The list excludes private audit actors and customer data and uses a bounded key range, with no supplier requests or writes.

Funding review additionally requires the native payment ledger to support the exact net order amount. Up to twenty receipts are checked; paid receipts must have a timestamp and CAD amount, non-payment rows must be terminal and unpaid. Pending, disputed, refunded or ambiguous records hold the review. A receipt fingerprint binds the approval to the reviewed records, without showing provider identifiers. This is a native ledger reconciliation, not a payout or cash-balance verification. Older funding reviews without this fingerprint need to be held and replaced before approval.

A pending order with an unchanged native balance and lines may now have its private production plan amended. Re-read it, choose Edit amendment plan, change the date, shipping allocation or eligible workshop route, then propose. Any pending or held amendment blocks the development payment handoff. A different administrator must re-read and approve the proposal against current capacity and rights. Held proposals can be replaced. Old plan facts and decisions remain in a bounded history (ten amendments). No outstanding or evidenced provider handoff is eligible. Repricing, product changes and settled orders remain in the native Orders workflow. Do not make a plan change concurrently with a payment handoff; the private check does not yet atomically reserve capacity or lock a remote payment. Production provider execution remains disabled.

## Private customer print artwork intake (activation held)

The native Custom Work request can attach one print-specific PNG after the written request is saved. This optional control is hidden unless `POD_CUSTOMER_UPLOAD_ENABLED=true` and the separate `CAIP_PRIVATE_MEDIA_BUCKET` binding is available. Do not enable until the bucket itself has verified private access and data retention/removal procedures are accepted. The separate generic reference-photo channel has public-URL behavior and must not be used for private print files. Review that legacy channel separately.

Choose a static 8-bit RGB/RGBA PNG of at most 8 MiB, 10,000 pixels per side and 16 megapixels. Confirm rights for private review. The server checks the native request token and a one-day intake window, bounds the upload stream, verifies PNG structure and header integrity, and records one immutable file with a SHA-256 checksum in the private bucket only. It does not decode the full PNG or validate print quality, identity or legal rights; inspect the file in a trusted offline viewer. There is no public URL, supplier contact, product publication, order, charge or automatic notification. If the upload fails, the written request is still saved. A repeated identical upload is safe; a different file needs a new request. Customer files and tokens never enter source control.

In Workshop capacity, enter the numeric Custom Request ID under Private customer print artwork. Admins can read the file metadata or download an inert .bin attachment for review; customer token holders cannot retrieve it. The customer rights attestation is not an approval. No real customer files have been used in acceptance. Confirm private R2 binding isolation, authenticated round-trip, removal/retention process, and print-quality review before enabling the public control. A bucket retention lock and deletion procedure are not supplied by this build.

## Signed supplier event receipt core (not connected)

The private Printify event receipt helper verifies the documented raw-body HMAC-SHA256 signature (`X-Pfy-Signature`) with a separate server-side webhook secret, expected shop, timestamp window, bounded JSON body and reviewed event topics. It requires a future explicit server-owned mapping between the provider order/line identifiers and native order/line IDs. Unmapped events and mismatched line references fail closed. Exact retries deduplicate by event ID and raw body digest; a changed signed payload under the same ID is a conflict. The receipt records only private review metadata; no customer details, tracking numbers, full provider payload, SKU or URLs are retained. Delivery and refund events do not prove exact shipment quantities or refund amounts and do not update native order/payment state.

The helper and synthetic tests are preparatory engineering only. No public webhook endpoint, secret, subscription, mapping-write authority, provider requests or live submission exists. Before activation, implement a bounded runtime endpoint within the existing source budget, exact native mapping from authorized provider responses, secure secret provisioning, real signed-event and replay acceptance, and operator reconciliation for exceptions and order transitions. See Printify's [API reference](https://developers.printify.com/) (Events and Securing your Webhooks). Do not enable supplier execution while the existing read-only credential and production gates remain in place.

The legacy Custom Work reference and supplied-condition photo fields now explicitly request non-confidential reference material only and do not promise private storage. They remain separate from private print artwork. Existing consent flags and gallery publication approval requirements are unchanged. This wording correction does not migrate or secure older media URLs; inventory their storage/access and plan a compatible private migration without deleting customer files. Until that compatibility review, do not upload confidential artwork into those fields.

### Shared private planning allocations
A recorded, current pending-order commitment with at most four workshop print lines can allocate units from the same private product-type planning capacity across orders. Compare-and-swap protects the shared ledger from simultaneous over-allocation; expired allocations cease to count automatically. An amended, paid, stale, or otherwise changed commitment is not current; release its allocation explicitly or let it expire. Capacity reductions are displayed as non-current when aggregate planned units exceed the latest policy. The bounded ledger supports 100 active orders and 1,000 audit events; a full ledger requires review rather than silently dropping evidence. This is not an inventory reservation, a checkout guarantee, a supplier handoff, or authority to produce/charge. It deliberately does not claim atomicity with external capacity or payment changes.

The signed supplier event review in the private Workshop Capacity dashboard reads one exact event ID bound to one native order. It checks the current mapping and native line membership, shows only the recorded review topic and timestamps, and holds when evidence has changed. No provider ID, raw payload, personal data, inferred shipment quantities, financial amount or payment/production transition is exposed or generated. Until authorized live mapping and subscription exist, an empty result is expected.

Private PNG intake additionally rejects duplicate or late metadata chunks, invalid colour-profile intent, incompatible transparency, malformed palette/density dimensions and corrupted ancillary checksums. Validation cost for metadata is bounded by fixed standard chunk lengths (palette at most 768 bytes). Large IDAT bodies are still not decompressed or claimed safe/print-ready; decoded quality/security acceptance and actual private-storage isolation remain activation gates.

To protect the Worker from oversized upstream responses, Printify GET reads bound decoded response streams before JSON parsing: 256 KiB for shops, 4 MiB for blueprint lists and 2 MiB for variant/provider/shipping reads. Excess bytes, invalid UTF-8 or more than 4,096 stream chunks fail closed. A content-length header is a preliminary check only; actual received bytes are counted. Larger catalogue responses require explicit engineering review, never partial staging.
The allocation read result now disables allocation when no current compatible plan or sufficient aggregate planning capacity exists. The write still independently verifies the exact order, evidence and ledger version.

### Exact supplier printable-position evidence
Selected Printify variants now retain only the bounded catalogue placeholder position, decoration method and pixel dimensions returned by the provider. A change to this evidence increments the saved catalogue revision, including loss of previously verified evidence. The studio displays selectable exact positions and pre-fills their template dimensions on opening a draft. A mismatched or missing position/dimension is held; funding review cannot pass without matching current independently reviewed proof evidence. Old drafts need a new revision after a changed supplier catalogue. This does not verify physical print quality, DPI, bleed, actual production lead time, colour compatibility or publication authority. It does not upload artwork or create provider products. See [Printify catalogue Variant properties](https://developers.printify.com/).

### Multi-product supplier creation review
Choose a saved private design and revision, select up to four product types, and review them together. Each row shows the exact selected shop, blueprint, provider, variant, supplier position/dimensions, native product and CAD retail price. Missing drafts, stale or changed supplier geometry, shipping, print bounds, cost holds, native SKU/price and recorded independent artwork approval hold only that row. Changing the design or revision clears the displayed result. This read-only evidence summary does not re-download archive bytes, independently verify rights, confirm a quote/FX, produce an upload ID, construct a provider write request, create/publish a product or approve fulfilment. A separate authorized, tested supplier-write integration and current file/quote verification are required before actual creation.

The current archive recheck also requires an active read configuration for the exact saved numeric shop ID and verifies both private archive object checksum metadata and independent uploader records using at most two HEAD requests per selected product. Missing or inaccessible objects, changed checksum metadata or mismatched shop configuration hold the row. This establishes current object metadata only; it does not fetch or decode artwork, revalidate the underlying account with a fresh network request, or establish legal rights or supplier acceptance.

For a complete design revision, select any combination of the twelve product types or Select all product types. The UI reviews groups of four sequentially, rather than performing an oversized request. A failed or mismatched response stops the remaining batches and explicitly marks previously displayed rows as partial evidence. A changed design/revision clears the results and prevents subsequent batches. These are separate current reads, not an atomic cross-product approval or a supplier upload operation.

### Private supplier creation intent
After selecting products, an operator may explicitly Record private creation intent. Each bounded request rechecks the same read-only evidence; held products create no record. A successful private intent stores only the exact design/revision/type, evidence fingerprint, internal actor/time and non-dispatch flags. Identical retries reconcile to EXISTS; changed evidence cannot silently replace an immutable record and returns CONFLICT; concurrent inserts reconcile through the unique settings key. The record is only an audit of the observed evidence, not a current atomic authorization, external product ID, supplier quote, transfer or order. Use a new reviewed design revision when evidence changes. Revalidate all evidence before any separately authorized future supplier operation.
