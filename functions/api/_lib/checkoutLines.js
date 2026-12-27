// POD-007. Native order totals are authoritative. Never redeem a credit here.
const cents = n => Number.isSafeInteger(n) && n >= 0;
export function checkoutLines(order, items) {
  const {subtotal_cents: subtotal, shipping_cents: shipping, tax_cents: tax,
    discount_cents: credit, total_cents: total, currency} = order;
  if (!Array.isArray(items) || !items.length || typeof currency !== 'string' ||
      !/^[A-Za-z]{3}$/.test(currency) || ![subtotal,shipping,tax,credit,total].every(cents) ||
      total === 0 || !cents(subtotal + shipping + tax) ||
      subtotal + shipping + tax - credit !== total) return null;

  const line = (name, unit_amount, quantity = 1) => ({
    price_data: {currency:currency.toLowerCase(), product_data:{name}, unit_amount}, quantity
  });
  let sum = 0;
  const lines = [];
  for (const item of items) {
    if (!cents(item.unit_price_cents) || !cents(item.quantity) || !item.quantity) return null;
    sum += item.unit_price_cents * item.quantity;
    if (!cents(sum)) return null;
    lines.push(line(String(item.product_name || 'Devil n Dove item').slice(0,200),
      item.unit_price_cents,item.quantity));
  }
  if (sum !== subtotal) return null;
  // Credit can cover shipping and tax too. Preserve itemization on the native order.
  if (credit) return [line('Devil n Dove order balance after credit',total)];
  if (shipping) lines.push(line('Shipping',shipping));
  if (tax) lines.push(line('Tax',tax));
  return lines;
}
