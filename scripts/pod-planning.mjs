// #1173. Isolated, pre-checkout manufacturing decisions. Never a dispatch authority.
const modes = new Set(['IN_HOUSE','PRINT_ON_DEMAND','HYBRID','SPECIAL_ORDER']);
const positive = n => Number.isSafeInteger(n) && n > 0;
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(s);

export function planLine(line, workshop, offers = []) {
  const decision = (route, reason, supplier = null, selectionKey = null) => Object.freeze({
    route, reason, supplier, selectionKey, dispatchAllowed:false, stockReserved:false
  });
  const hold = reason => decision('HOLD', reason);
  if (!line || !modes.has(line.mode) || !positive(line.productId) ||
      !key(line.variant) || !positive(line.quantity)) return hold('INVALID_LINE');
  if (line.stage !== 'QUOTE') return hold('KEEP_EXISTING_COMMITMENT');
  if (line.private !== false || line.approved !== true) return hold('RESTRICTED');
  if (line.mode === 'SPECIAL_ORDER') return hold('MANUAL_QUOTE');
  if (line.mode !== 'PRINT_ON_DEMAND') {
    if (workshop?.available === true && Number.isSafeInteger(workshop.remaining) &&
        workshop.remaining >= line.quantity) return decision('IN_HOUSE','CAPACITY_AVAILABLE');
    if (line.mode === 'IN_HOUSE' || line.overflowApproved !== true)
      return hold('WORKSHOP_REVIEW');
  }
  if (!positive(line.retailCadCents) || !positive(line.maxDays) ||
      !key(line.destination) || !key(line.designRevision) || !Array.isArray(offers))
    return hold('INCOMPLETE_QUOTE');
  const eligible = offers.filter(o => o && key(o.supplier) && o.enabled === true &&
    o.finishedGoods === true && o.approved === true && o.qualityApproved === true &&
    o.marginApproved === true && o.quoteCurrent === true &&
    o.productId === line.productId && o.variant === line.variant &&
    o.designRevision === line.designRevision && o.destination === line.destination &&
    o.quantity === line.quantity && o.retailCadCents === line.retailCadCents &&
    positive(o.days) && o.days <= line.maxDays && positive(o.landedCadCents));
  // Only prefer local production for equally priced, qualifying offers.
  eligible.sort((a,b) => a.landedCadCents-b.landedCadCents ||
    Number(b.country==='CA')-Number(a.country==='CA') || a.days-b.days);
  return eligible.length ? decision('PRINT_ON_DEMAND','REVIEW_REQUIRED',eligible[0].supplier,eligible[0].selectionKey)
                         : hold('NO_APPROVED_MATCH');
}

// A fake line ledger for rehearsing duplicate and conflicting order events.
// Never accept addresses, artwork, payment credentials or production identifiers.
export function rehearsal() {
  const seen = new Map();
  return ({orderRef,lineRef,plan,paid,approved}) => {
    if (![orderRef,lineRef].every(x => key(x) && x.startsWith('TEST-')) ||
        paid !== true || approved !== true || plan?.route !== 'PRINT_ON_DEMAND' ||
        !key(plan.supplier)) return 'HOLD';
    const id = JSON.stringify([orderRef,lineRef]);
    if (seen.has(id)) return seen.get(id) === plan.supplier ? 'DUPLICATE' : 'CONFLICT';
    seen.set(id,plan.supplier);
    return 'SIMULATED_ONLY';
  };
}
