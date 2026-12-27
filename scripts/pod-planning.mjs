const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(s);
export {planLine} from '../public/js/pod-review.js';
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
