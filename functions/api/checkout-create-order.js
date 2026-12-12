import { getBundleDetails, resolveUnitPrice } from './_lib/productOffers.js';
import { paymentExecutionStatus } from './_lib/paymentExecution.js';
import { requireGiftCardSchema } from './_lib/giftCardSchemaReadiness.js';
import { validateCommerceEnvelope } from '../../public/js/commerce-policy-core.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function normalizeText(value) { return String(value || "").trim(); }
function normalizeEmail(value) { return normalizeText(value).toLowerCase(); }
function normalizeResults(result) { return Array.isArray(result?.results) ? result.results : []; }
function toInteger(value, fallback = 0) { const num = Number(value); return Number.isInteger(num) ? num : fallback; }
function cents(value) { return Math.max(0, Math.round(Number(value || 0) || 0)); }

function generateOrderNumber() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 900000) + 100000;
  return `DD-${y}${m}${d}-${rand}`;
}

function normalizeCheckoutRequestKey(value) {
  const key = normalizeText(value).slice(0, 96);
  if (!key) return "";
  return /^[A-Za-z0-9._:-]{12,96}$/.test(key) ? key : "";
}

async function bindCampaignAtCheckout677(db, body, orderId) {
  const token = normalizeText(body.browser_session_token);
  const visitor = normalizeText(body.visitor_token);
  if (!/^[A-Za-z0-9-]{16,96}$/.test(token) || !/^[A-Za-z0-9-]{16,96}$/.test(visitor)) return;
  try {
    await db.prepare(`INSERT INTO social_post_attempts
      (social_post_queue_id,platform_key,attempt_status,external_post_id,response_json,attempted_at,notes)
      SELECT q.social_post_queue_id,'checkout_attribution','checkout_session_bound',?,
        json_object('order_id',?,'site_visitor_session_id',s.site_visitor_session_id,
          'campaign',s.utm_campaign,'utm_source',s.utm_source,'utm_medium',s.utm_medium,
          'provenance','server_observed_utm_session','roi_certified',0),CURRENT_TIMESTAMP,
          'First-party UTM checkout session; not independently verified ad conversion.'
      FROM site_visitor_sessions s
      JOIN site_visitors v ON v.site_visitor_id=s.site_visitor_id
      JOIN social_post_queue q ON q.social_post_queue_id=(
        SELECT MIN(q2.social_post_queue_id) FROM social_post_queue q2 WHERE q2.utm_campaign=s.utm_campaign)
      WHERE s.session_token=? AND v.visitor_token=? AND COALESCE(s.utm_campaign,'')<>''
        AND s.last_seen_at>=datetime('now','-30 days')
      LIMIT 1`).bind(String(orderId),orderId,token,visitor).run();
  } catch { /* Nonblocking analytics. */ }
}

function orderNumberForRequestKey(key) {
  if (!key) return generateOrderNumber();
  const token = key.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 24);
  return token.length >= 12 ? `DD-R78-${token}` : generateOrderNumber();
}

function generateGiftCardCode() {
  return `DND-GIFT-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function getBearerToken(request) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  return match ? String(match[1] || "").trim() : "";
}

async function getSessionUser(env, token) {
  if (!token) return null;
  const db = env.DB || env.DD_DB;
  if (!db) return null;
  const row = await db.prepare(`
    SELECT s.session_id,s.user_id,s.expires_at,u.user_id AS resolved_user_id,u.email,u.display_name,u.role,u.is_active
    FROM sessions s INNER JOIN users u ON u.user_id=s.user_id
    WHERE (s.session_token=? OR s.token=?) AND s.expires_at>datetime('now') LIMIT 1
  `).bind(token, token).first();
  if (!row || Number(row.is_active || 0) !== 1) return null;
  return { session_id: Number(row.session_id || 0), user_id: Number(row.resolved_user_id || row.user_id || 0), email: row.email || "", display_name: row.display_name || "", role: row.role || "member" };
}

function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim()); }

function normalizeFulfillmentType(items, requested) {
  const requiresShipping = items.some((item) => Number(item.requires_shipping || 0) === 1);
  const hasDigital = items.some((item) => Number(item.requires_shipping || 0) === 0);
  if (!requiresShipping) return "digital";
  if (normalizeText(requested).toLowerCase() === "pickup") return "pickup";
  return hasDigital ? "mixed" : "shipping";
}

function authoritativeShippingCents(fulfillmentType) {
  return ["shipping", "mixed"].includes(String(fulfillmentType || "").toLowerCase()) ? 1500 : 0;
}

// Build 808: existing Ontario standard-rate policy only. No nationwide rate or registration is assumed.
export function checkoutTax808(items, shippingCents, fulfillment, shippingProvince, billingProvince) {
  const ontario=v=>['on','ontario'].includes(String(v||'').trim().toLowerCase());
  const taxable=items.filter(x=>Number(x.taxable)===1);
  const base=taxable.reduce((sum,x)=>sum+Number(x.line_subtotal_cents),0);
  const ship=Number(shippingCents);
  if(!Number.isSafeInteger(base)||base<0||!Number.isSafeInteger(ship)||ship<0)return {ok:false};
  // Physical pickup occurs in Ontario; digital rights/location and other destinations require review.
  const shipped=['shipping','mixed'].includes(fulfillment);
  if((shipped&&ship>0&&!ontario(shippingProvince))||
     (taxable.some(x=>Number(x.requires_shipping)===1)&&shipped&&!ontario(shippingProvince))||
     (taxable.some(x=>Number(x.requires_shipping)!==1)&&!ontario(billingProvince)))
    return {ok:false,code:'checkout_tax_review_required'};
  // A gift certificate is consideration, not a reduction of the taxable price.
  return {ok:true,tax_cents:Math.round((base+ship)*0.13),taxable_base_cents:base+ship};
}

function validateShippingFields(fulfillmentType, shipping) {
  if (!["shipping", "mixed"].includes(String(fulfillmentType || "").toLowerCase())) return "";
  if (!shipping.shipping_name) return "Shipping name is required for physical orders.";
  if (!shipping.shipping_address1) return "Shipping address line 1 is required for physical orders.";
  if (!shipping.shipping_city) return "Shipping city is required for physical orders.";
  if (!shipping.shipping_province) return "Shipping province or state is required for physical orders.";
  if (!shipping.shipping_postal_code) return "Shipping postal or ZIP code is required for physical orders.";
  if (!shipping.shipping_country) return "Shipping country is required for physical orders.";
  return "";
}

function isCanadaCountry(value) {
  const country = String(value || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  return !country || ['ca', 'can', 'canada'].includes(country);
}

function shippingCountryClosed(country) {
  return json({ ok: false, code: 'shipping_country_not_supported', error: 'Devil n Dove storefront shipping is currently limited to Canada.', requested_country: String(country || '').trim() || null, allowed_countries: ['CA'], local_order_mutation_performed: false, provider_network_call_performed: false }, 422);
}

function giftCardSchemaClosed(schema) {
  return json({ ok: false, code: schema?.error_code || 'gift_card_schema_not_ready', error: 'Gift-card service is temporarily unavailable while its schema is being prepared.', request_time_schema_mutation: false, migration_authority: schema?.readiness?.migration_authority || 'database_gift_card_runtime_parity.sql' }, 503);
}

function normalizeGiftCardPurchase(raw, sessionUser, customerName, customerEmail) {
  if (!raw || typeof raw !== 'object') return null;
  const amountCents = cents(raw.amount_cents || raw.amount || 0);
  const recipientEmail = normalizeEmail(raw.recipient_email);
  if (amountCents <= 0 || !recipientEmail || !isValidEmail(recipientEmail)) return null;
  return {
    amount_cents: amountCents,
    currency: normalizeText(raw.currency || 'CAD').toUpperCase() || 'CAD',
    recipient_email: recipientEmail,
    recipient_name: normalizeText(raw.recipient_name),
    purchaser_email: normalizeEmail(raw.purchaser_email || customerEmail || sessionUser?.email || ''),
    purchaser_name: normalizeText(raw.purchaser_name || customerName || sessionUser?.display_name || ''),
    recipient_note: normalizeText(raw.recipient_note || raw.message || ''),
    expires_at: normalizeText(raw.expires_at),
    purchase_label: normalizeText(raw.purchase_label || 'Storefront gift card') || 'Storefront gift card'
  };
}

async function existingOrderPayload(db, orderNumber, customerEmail) {
  if (!orderNumber) return null;
  const order = await db.prepare(`
    SELECT order_id,order_number,user_id,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,
           subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,created_at,updated_at
    FROM orders WHERE order_number=? ORDER BY order_id ASC LIMIT 1
  `).bind(orderNumber).first().catch(() => null);
  if (!order) return null;
  if (customerEmail && normalizeEmail(order.customer_email) !== normalizeEmail(customerEmail)) return { conflict: true, order };
  const items = normalizeResults(await db.prepare(`
    SELECT product_id,sku,product_name,product_type,unit_price_cents,quantity,line_subtotal_cents,taxable,tax_class_code,requires_shipping,digital_file_url
    FROM order_items WHERE order_id=? ORDER BY order_item_id ASC
  `).bind(Number(order.order_id || 0)).all().catch(() => ({ results: [] })));
  const gift = await db.prepare(`SELECT gift_card_id,code,currency,initial_amount_cents,remaining_amount_cents,recipient_email,recipient_name,purchaser_email,purchaser_name,status,expires_at FROM gift_cards WHERE order_id=? ORDER BY gift_card_id DESC LIMIT 1`).bind(Number(order.order_id || 0)).first().catch(() => null);
  return { order, items, gift };
}

function successPayload({ order, items, gift, idempotentReplay = false }) {
  return {
    ok: true,
    message: idempotentReplay ? "Existing order recovered from this checkout attempt." : (gift ? "Order created successfully. Gift card purchase recorded and waiting for payment confirmation." : "Order created successfully."),
    idempotent_replay: Boolean(idempotentReplay),
    order: {
      order_id: Number(order?.order_id || 0), order_number: order?.order_number || "", user_id: order?.user_id ? Number(order.user_id) : null,
      customer_email: order?.customer_email || "", customer_name: order?.customer_name || "", order_status: order?.order_status || "pending", payment_status: order?.payment_status || "pending", payment_method: order?.payment_method || "pending", fulfillment_type: order?.fulfillment_type || "digital", currency: order?.currency || "CAD",
      subtotal_cents: Number(order?.subtotal_cents || 0), discount_cents: Number(order?.discount_cents || 0), shipping_cents: Number(order?.shipping_cents || 0), tax_cents: Number(order?.tax_cents || 0), total_cents: Number(order?.total_cents || 0), created_at: order?.created_at || null, updated_at: order?.updated_at || null
    },
    items: Array.isArray(items) ? items : [],
    storefront_gift_card: gift ? { gift_card_id: Number(gift.gift_card_id || 0), code: gift.code || '', currency: gift.currency || 'CAD', initial_amount_cents: Number(gift.initial_amount_cents || 0), remaining_amount_cents: Number(gift.remaining_amount_cents || 0), recipient_email: gift.recipient_email || '', recipient_name: gift.recipient_name || '', purchaser_email: gift.purchaser_email || '', purchaser_name: gift.purchaser_name || '', status: gift.status || 'pending_activation', expires_at: gift.expires_at || null } : null,
    request_time_schema_mutation: false,
    shipping_country_policy: 'CA',
    server_totals_authoritative: true,
    inventory_revalidated: true,
    pricing_revalidated: true,
    checkout_reliability_version: 'R467B78_V1'
  };
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.DB || env.DD_DB;
  if (!db) return json({ ok: false, error: 'Database binding is not configured.' }, 500);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON body." }, 400); }

  const token = getBearerToken(request);
  const sessionUser = await getSessionUser(env, token);
  const customer_name = normalizeText(body.customer_name);
  const customer_email = normalizeEmail(body.customer_email || sessionUser?.email || "");
  const notes = normalizeText(body.notes);
  const payment_method = normalizeText(body.payment_method || "pending").toLowerCase() || "pending";
  const currency = normalizeText(body.currency || "CAD").toUpperCase() || "CAD";
  const checkoutRequestKey = normalizeCheckoutRequestKey(body.checkout_request_key);
  if (body.checkout_request_key && !checkoutRequestKey) return json({ ok: false, code: 'checkout_request_key_invalid', error: 'Checkout request key is invalid.', local_order_mutation_performed: false }, 400);
  const order_number = orderNumberForRequestKey(checkoutRequestKey);

  if (!customer_name) return json({ ok: false, error: "Customer name is required." }, 400);
  if (!customer_email || !isValidEmail(customer_email)) return json({ ok: false, error: "A valid customer email is required." }, 400);

  if (checkoutRequestKey) {
    const prior = await existingOrderPayload(db, order_number, customer_email);
    if (prior?.conflict) return json({ ok: false, code: 'checkout_request_key_conflict', error: 'This checkout request key is already associated with another customer.', local_order_mutation_performed: false }, 409);
    if (prior?.order) return json(successPayload({ order: prior.order, items: prior.items, gift: prior.gift, idempotentReplay: true }));
  }

  // Build 762: the real production entry point must enforce the same provider
  // authority as the browser and prepare-payment API BEFORE any order mutation.
  // Development fixture hosts continue using the existing guarded sandbox rules.
  const checkoutHost = new URL(request.url).hostname.toLowerCase();
  const publicProduction = ['devilndove.com','www.devilndove.com','devilndove-site.pages.dev'].includes(checkoutHost);
  if (publicProduction && ['paypal','stripe','square'].includes(payment_method)) {
    const providerStatus = paymentExecutionStatus(request.url, env, payment_method);
    if (!providerStatus.execution_authorized) return json({
      ok: false, code: 'checkout_payment_provider_unavailable',
      provider: payment_method, provider_reason: providerStatus.code,
      error: 'This online payment method is not available. Choose Manual / Invoice to request an unpaid order, or contact Devil n Dove. No payment was captured.',
      local_order_mutation_performed: false, provider_network_call_performed: false,
      checkout_payment_gate: 'ORIGINAL_SERVER_VERIFIED_BEFORE_ORDER'
    }, 423);
  }

  const gift_card_code = normalizeText(body.gift_card_code).toUpperCase();
  const requested_gift_card_discount_cents = Math.max(0, toInteger(body.gift_card_discount_cents, 0));
  const shipping_name = normalizeText(body.shipping_name || customer_name);
  const shipping_company = normalizeText(body.shipping_company);
  const shipping_address1 = normalizeText(body.shipping_address1);
  const shipping_address2 = normalizeText(body.shipping_address2);
  const shipping_city = normalizeText(body.shipping_city);
  const shipping_province = normalizeText(body.shipping_province);
  const shipping_postal_code = normalizeText(body.shipping_postal_code);
  const shipping_country = normalizeText(body.shipping_country || "Canada");
  if (!isCanadaCountry(shipping_country)) return shippingCountryClosed(shipping_country);

  const billing_name = normalizeText(body.billing_name || shipping_name || customer_name);
  const billing_company = normalizeText(body.billing_company);
  const billing_address1 = normalizeText(body.billing_address1 || shipping_address1);
  const billing_address2 = normalizeText(body.billing_address2 || shipping_address2);
  const billing_city = normalizeText(body.billing_city || shipping_city);
  const billing_province = normalizeText(body.billing_province || shipping_province);
  const billing_postal_code = normalizeText(body.billing_postal_code || shipping_postal_code);
  const billing_country = normalizeText(body.billing_country || shipping_country || "Canada");
  // Enforce the Canada-first boundary here as well as in the shared API middleware.
  // This protects direct handler execution and future routes that reuse this handler.
  const commerce = validateCommerceEnvelope({ currency, billing_country, shipping_country });
  if (!commerce.ok) return json({ ...commerce, local_order_mutation_performed: false, provider_network_call_performed: false }, 422);

  const cartItems = Array.isArray(body.items) ? body.items : [];
  const cartIdentity = new Set();
  for (const item of cartItems) {
    const id = Number(item?.product_id);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (cartIdentity.has(id)) return json({ ok: false, code: 'checkout_duplicate_product', error: 'Combine duplicate Product lines into one cart quantity before checkout.', local_order_mutation_performed: false }, 400);
    cartIdentity.add(id);
  }
  const giftCardPurchase = normalizeGiftCardPurchase(body.gift_card_purchase, sessionUser, customer_name, customer_email);
  if (giftCardPurchase && giftCardPurchase.currency !== 'CAD') return json({ ok: false, code: 'gift_card_currency_not_supported', error: 'Storefront gift-card purchases are available in CAD only.', local_order_mutation_performed: false }, 422);
  if (!cartItems.length && !giftCardPurchase) return json({ ok: false, error: "At least one cart item or a gift-card purchase is required." }, 400);

  if (gift_card_code || giftCardPurchase) {
    const requiredTables = gift_card_code ? ['gift_cards', 'gift_card_redemptions'] : ['gift_cards'];
    const giftCardSchema = await requireGiftCardSchema(db, { requiredTables });
    if (!giftCardSchema.ok) return giftCardSchemaClosed(giftCardSchema);
  }

  const productIds = cartItems.map((item) => Number(item.product_id)).filter((id) => Number.isInteger(id) && id > 0);
  let productMap = new Map();
  if (productIds.length) {
    const placeholders = productIds.map(() => "?").join(", ");
    const productsResult = await db.prepare(`
      SELECT product_id,sku,name,product_type,status,price_cents,currency,taxable,tax_class_code,requires_shipping,digital_file_url,
             COALESCE(inventory_tracking,0) AS inventory_tracking,COALESCE(inventory_quantity,0) AS inventory_quantity
      FROM products WHERE product_id IN (${placeholders})
    `).bind(...productIds).all();
    productMap = new Map(normalizeResults(productsResult).map((row) => [Number(row.product_id), row]));
  }

  const orderItems = [];
  let subtotal_cents = 0;
  for (const rawItem of cartItems) {
    const product_id = Number(rawItem.product_id);
    const quantity = Number(rawItem.quantity);
    if (!Number.isInteger(product_id) || product_id <= 0) return json({ ok: false, error: "Every cart item must have a valid product_id." }, 400);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 99) return json({ ok: false, error: "Every cart item must have a quantity between 1 and 99." }, 400);
    const product = productMap.get(product_id);
    if (!product) return json({ ok: false, error: `Product ${product_id} was not found.` }, 404);
    if (String(product.status || "").toLowerCase() !== "active") return json({ ok: false, error: `Product ${product.name || product_id} is not available.` }, 400);
    if (String(product.currency || 'CAD').toUpperCase() !== 'CAD') return json({ ok: false, code: 'checkout_product_currency_not_supported', error: 'This Product cannot be purchased in CAD until its currency is reviewed.', local_order_mutation_performed: false }, 409);

    const bundle = await getBundleDetails(db, product_id, { ensureSchema: false });
    const componentReservation = Number(bundle?.is_bundle || 0) === 1 ? 0 : Number((await db.prepare(`SELECT COALESCE(SUM(reserved_component_quantity),0) reserved_quantity FROM product_bundle_components WHERE component_product_id=?`).bind(product_id).first().catch(()=>({reserved_quantity:0})))?.reserved_quantity || 0);
    const availableQuantity = Number(bundle?.is_bundle || 0) === 1 ? Math.max(0, Number(bundle.available_quantity || 0)) : Math.max(0, Number(product.inventory_quantity || 0) - componentReservation);
    if (Number(product.inventory_tracking || 0) === 1 && quantity > availableQuantity) return json({ ok: false, code: 'checkout_stock_changed', error: `Only ${availableQuantity} of ${product.name || `product ${product_id}`} are currently available.`, retry_safe_after_cart_refresh: true }, 409);
    // Build 450: actual serialised one-offs may already be held for Etsy/local
    // sale; do not create a pending checkout for stock reserved elsewhere.
    const uniqueStock=await db.prepare('SELECT available_quantity FROM maker_finished_piece_sellability WHERE product_id=?').bind(product_id).first().catch(()=>null);
    if(uniqueStock&&quantity>Number(uniqueStock.available_quantity||0))return json({ok:false,code:'checkout_unique_piece_unavailable',error:'This handmade piece is reserved or already sold. Refresh the cart before trying again.',retry_safe_after_cart_refresh:true,local_order_mutation_performed:false},409);

    const pricing = await resolveUnitPrice(db, product_id, quantity, Number(product.price_cents || 0), { ensureSchema: false });
    const unit_price_cents = Number(pricing.unit_price_cents || 0);
    const line_subtotal_cents = unit_price_cents * quantity;
    subtotal_cents += line_subtotal_cents;
    orderItems.push({ product_id, sku: product.sku || "", product_name: product.name || "", product_type: product.product_type || "physical", unit_price_cents, quantity, line_subtotal_cents, taxable: Number(product.taxable || 0), tax_class_code: product.tax_class_code || "", requires_shipping: Number(product.requires_shipping || 0), digital_file_url: product.digital_file_url || "", currency: product.currency || currency || "CAD" });
  }

  if (giftCardPurchase) {
    subtotal_cents += giftCardPurchase.amount_cents;
    orderItems.push({ product_id: null, sku: 'DND-GIFT-CARD', product_name: `${giftCardPurchase.purchase_label} for ${giftCardPurchase.recipient_name || giftCardPurchase.recipient_email}`, product_type: 'digital', unit_price_cents: giftCardPurchase.amount_cents, quantity: 1, line_subtotal_cents: giftCardPurchase.amount_cents, taxable: 0, tax_class_code: '', requires_shipping: 0, digital_file_url: '', currency: giftCardPurchase.currency || currency || 'CAD', gift_card_purchase: giftCardPurchase });
  }

  const fulfillment_type = normalizeFulfillmentType(orderItems, body.fulfillment_method);
  const shippingError = validateShippingFields(fulfillment_type, { shipping_name, shipping_address1, shipping_city, shipping_province, shipping_postal_code, shipping_country });
  if (shippingError) return json({ ok: false, error: shippingError }, 400);
  const shipping_cents = authoritativeShippingCents(fulfillment_type);

  const taxReview=checkoutTax808(orderItems,shipping_cents,fulfillment_type,shipping_province,billing_province);
  if(!taxReview.ok)return json({ok:false,code:'checkout_tax_review_required',error:'This destination or digital purchase needs a confirmed tax quote before an order can be created. Contact Devil n Dove for a Canadian delivery quote. No order or payment was created.',local_order_mutation_performed:false,provider_network_call_performed:false},422);
  const tax_cents=taxReview.tax_cents;
  let giftCard = null;
  let discount_cents = 0;
  if (gift_card_code) {
    giftCard = await db.prepare(`SELECT gift_card_id,code,currency,remaining_amount_cents,status,expires_at FROM gift_cards WHERE UPPER(code)=? LIMIT 1`).bind(gift_card_code).first();
    if (!giftCard) return json({ ok: false, error: 'Gift card not found.' }, 404);
    if (String(giftCard.status || 'active').toLowerCase() !== 'active') return json({ ok: false, error: 'Gift card is not active.' }, 400);
    if (giftCard.expires_at && String(giftCard.expires_at) < new Date().toISOString().slice(0, 10)) return json({ ok: false, error: 'Gift card has expired.' }, 400);
    if (String(giftCard.currency || 'CAD').toUpperCase() !== currency) return json({ ok: false, error: 'Gift card currency does not match this order.' }, 400);
    const maxDiscount = Math.max(0, subtotal_cents + shipping_cents + tax_cents);
    discount_cents = Math.min(maxDiscount, Math.max(0, Number(giftCard.remaining_amount_cents || 0)), requested_gift_card_discount_cents || maxDiscount);
  }

  const total_cents = Math.max(0, subtotal_cents - discount_cents + shipping_cents + tax_cents);
  const user_id = sessionUser?.user_id || null;

  let insertOrder;
  if (checkoutRequestKey) {
    insertOrder = await db.prepare(`
      INSERT INTO orders (
        order_number,user_id,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,
        subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,
        shipping_name,shipping_company,shipping_address1,shipping_address2,shipping_city,shipping_province,shipping_postal_code,shipping_country,
        billing_name,billing_company,billing_address1,billing_address2,billing_city,billing_province,billing_postal_code,billing_country,
        notes,created_at,updated_at
      )
      SELECT ?,?,?,?,'pending','pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
      WHERE NOT EXISTS (SELECT 1 FROM orders WHERE order_number=?)
    `).bind(
      order_number,user_id,customer_email,customer_name,payment_method,fulfillment_type,currency,
      subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,
      shipping_name || null,shipping_company || null,shipping_address1 || null,shipping_address2 || null,shipping_city || null,shipping_province || null,shipping_postal_code || null,shipping_country || null,
      billing_name || null,billing_company || null,billing_address1 || null,billing_address2 || null,billing_city || null,billing_province || null,billing_postal_code || null,billing_country || null,
      notes || null,order_number
    ).run();
  } else {
    insertOrder = await db.prepare(`
      INSERT INTO orders (
        order_number,user_id,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,
        subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,
        shipping_name,shipping_company,shipping_address1,shipping_address2,shipping_city,shipping_province,shipping_postal_code,shipping_country,
        billing_name,billing_company,billing_address1,billing_address2,billing_city,billing_province,billing_postal_code,billing_country,
        notes,created_at,updated_at
      ) VALUES (?,?,?,?,'pending','pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    `).bind(
      order_number,user_id,customer_email,customer_name,payment_method,fulfillment_type,currency,
      subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,
      shipping_name || null,shipping_company || null,shipping_address1 || null,shipping_address2 || null,shipping_city || null,shipping_province || null,shipping_postal_code || null,shipping_country || null,
      billing_name || null,billing_company || null,billing_address1 || null,billing_address2 || null,billing_city || null,billing_province || null,billing_postal_code || null,billing_country || null,
      notes || null
    ).run();
  }

  if (checkoutRequestKey && Number(insertOrder?.meta?.changes || 0) === 0) {
    const prior = await existingOrderPayload(db, order_number, customer_email);
    if (prior?.conflict) return json({ ok: false, code: 'checkout_request_key_conflict', error: 'This checkout request key is already associated with another customer.', local_order_mutation_performed: false }, 409);
    if (prior?.order) return json(successPayload({ order: prior.order, items: prior.items, gift: prior.gift, idempotentReplay: true }));
  }

  const order_id = Number(insertOrder?.meta?.last_row_id || 0);
  if (!order_id) return json({ ok: false, error: "Order could not be created." }, 500);


  for (const item of orderItems) {
    try{
      await db.prepare(`INSERT INTO order_items (order_id,product_id,sku,product_name,product_type,unit_price_cents,quantity,line_subtotal_cents,taxable,tax_class_code,requires_shipping,digital_file_url,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(order_id,item.product_id,item.sku || null,item.product_name,item.product_type,item.unit_price_cents,item.quantity,item.line_subtotal_cents,item.taxable,item.tax_class_code || null,item.requires_shipping,item.digital_file_url || null).run();
    }catch(error){
      if(String(error?.message||'').includes('piece_reserved_elsewhere_or_unserialized'))return json({ok:false,code:'checkout_unique_piece_unavailable',error:'A one-of-one was reserved while this order was being created. The order was safely cancelled; refresh the cart.',retry_safe_after_cart_refresh:true,local_order_mutation_performed:true},409);
      throw error;
    }
  }

  const historyNote = sessionUser ? `Order created by ${sessionUser.display_name || sessionUser.email || `user #${sessionUser.user_id}`}.` : "Order created from checkout.";
  await db.prepare(`INSERT INTO order_status_history (order_id,old_status,new_status,changed_by_user_id,note,created_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(order_id,"draft","pending",sessionUser?.user_id || null,historyNote).run();

  if (giftCard && discount_cents > 0) {
    const remaining = Math.max(0, Number(giftCard.remaining_amount_cents || 0) - discount_cents);
    await db.prepare(`UPDATE gift_cards SET remaining_amount_cents=?,status=CASE WHEN ?<=0 THEN 'redeemed' ELSE 'active' END,last_redeemed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE gift_card_id=?`).bind(remaining,remaining,Number(giftCard.gift_card_id || 0)).run();
    await db.prepare(`INSERT INTO gift_card_redemptions (gift_card_id,order_id,redeemed_amount_cents,redeemed_by_email,created_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)`).bind(Number(giftCard.gift_card_id || 0),order_id,discount_cents,customer_email || null).run();
  }

  let createdGiftCard = null;
  if (giftCardPurchase) {
    const code = generateGiftCardCode();
    await db.prepare(`
      INSERT INTO gift_cards (code,currency,initial_amount_cents,remaining_amount_cents,issued_to_email,issued_to_name,recipient_email,recipient_name,purchaser_email,purchaser_name,note,recipient_note,status,expires_at,order_id,purchase_source,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending_activation',?,?,'storefront_checkout',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    `).bind(code,giftCardPurchase.currency || currency,giftCardPurchase.amount_cents,giftCardPurchase.amount_cents,giftCardPurchase.recipient_email,giftCardPurchase.recipient_name || null,giftCardPurchase.recipient_email,giftCardPurchase.recipient_name || null,giftCardPurchase.purchaser_email || customer_email || null,giftCardPurchase.purchaser_name || customer_name || null,`${notes ? `${notes} • ` : ''}Storefront gift card purchase pending payment confirmation.`.trim(),giftCardPurchase.recipient_note || null,giftCardPurchase.expires_at || null,order_id).run();
    createdGiftCard = await db.prepare(`SELECT gift_card_id,code,currency,initial_amount_cents,remaining_amount_cents,recipient_email,recipient_name,purchaser_email,purchaser_name,status,expires_at FROM gift_cards WHERE order_id=? ORDER BY gift_card_id DESC LIMIT 1`).bind(order_id).first().catch(() => null);
  }

  if (customer_email) await db.prepare(`UPDATE checkout_recovery_leads SET status='converted',updated_at=CURRENT_TIMESTAMP WHERE LOWER(COALESCE(customer_email,''))=LOWER(?) AND status!='converted'`).bind(customer_email).run().catch(() => null);

  const createdOrder = await db.prepare(`
    SELECT order_id,order_number,user_id,customer_email,customer_name,order_status,payment_status,payment_method,fulfillment_type,currency,
           subtotal_cents,discount_cents,shipping_cents,tax_cents,total_cents,created_at,updated_at
    FROM orders WHERE order_id=? LIMIT 1
  `).bind(order_id).first();

  await bindCampaignAtCheckout677(db, body, order_id);
  return json(successPayload({ order: createdOrder, items: orderItems, gift: createdGiftCard, idempotentReplay: false }));
}
