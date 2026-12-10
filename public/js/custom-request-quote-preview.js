// File: /public/js/custom-request-quote-preview.js
// Brief description: Public token-protected custom quote preview with line-item estimates and accept/decline response controls.

document.addEventListener('DOMContentLoaded', () => {
  const mount = document.getElementById('customQuotePreviewMount');
  if (!mount) return;
  const params = new URLSearchParams(window.location.search || '');
  const token = params.get('token') || '';
  function esc(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function setMessage(text, isError = false) { const el = document.getElementById('quotePreviewMessage'); if (!el) return; el.textContent = text || ''; el.style.display = text ? 'block' : 'none'; el.style.color = isError ? '#b00020' : '#0a7a2f'; }
  function batchTermsHtml(quote) {
    const t=quote.batch_terms||null,tiers=quote.quantity_tiers||[];
    if(!t)return '';
    const selected=tiers.find(x=>x.is_selected)||null;
    const lead=(t.lead_time_min_days!=null||t.lead_time_max_days!=null)?`${t.lead_time_min_days??'?'}–${t.lead_time_max_days??'?'} days`:(t.lead_time_assumption||'To be confirmed');
    const cost=t.production_cost_state==='unknown'?'Unknown — not treated as zero':t.production_cost_state==='partial'?'Partial — still under review':'Reviewed';
    return `<h3>Batch / corporate assumptions</h3><div class="admin-table-wrap quote-preview-lines"><table><tbody>
      <tr><th>Quantity</th><td>Requested ${esc(t.requested_quantity||'—')} • Quoted ${esc(t.quote_quantity||1)}</td></tr>
      <tr><th>Selected tier</th><td>${selected?`${esc(selected.tier_label)} • ${selected.min_quantity}${selected.max_quantity?'–'+selected.max_quantity:'+'} • ${esc(selected.unit_amount_label)} / unit`:'No selected tier'}</td></tr>
      <tr><th>Setup / sample</th><td>${esc(t.setup_charge_label)} setup • ${esc(t.prototype_sample_charge_label)} prototype/sample</td></tr>
      <tr><th>Personalization</th><td>${esc(t.personalization_scope||'unknown')}${t.personalization_notes?' • '+esc(t.personalization_notes):''}</td></tr>
      <tr><th>Packaging</th><td>${esc(t.packaging_choice||'To be confirmed')}${Number(t.packaging_charge_cents||0)>0?' • '+esc(t.packaging_charge_label)+' / unit':''}</td></tr>
      <tr><th>Lead time</th><td>${esc(lead)}</td></tr>
      <tr><th>Handoff</th><td>${esc(String(t.handoff_method||'tbd').replace(/_/g,' '))}${t.handoff_notes?' • '+esc(t.handoff_notes):''}</td></tr>
      <tr><th>Production-cost evidence</th><td>${esc(cost)}${t.production_cost_note?' • '+esc(t.production_cost_note):''}</td></tr>
      ${t.corporate_event_context?`<tr><th>Corporate / event context</th><td>${esc(t.corporate_event_context)}</td></tr>`:''}
      ${quote.expires_at?`<tr><th>Quote expiry</th><td>${esc(String(quote.expires_at).slice(0,10))}</td></tr>`:''}
    </tbody></table></div>`;
  }
  let revision=null,busy=false;
  function render(data) {
    revision=data.revision||null;
    const quote = data.quote || {};
    const closed = !['active', 'viewed'].includes(String(quote.share_status || ''));
    if(closed){mount.innerHTML=`<h2>${esc(quote.title||'Commission quote')}</h2><p>Revision ${esc(quote.version_number||'—')} · ${esc(quote.share_status||'closed')}</p><p>This quote is closed. Contact Devil n Dove for the current version or original response receipt. No payment is taken here.</p><div id="quotePreviewMessage" role="status"></div>`;return;}
    mount.innerHTML = `<div class="quote-preview-card"><div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap"><div><h2 style="margin-top:0">${esc(quote.title || 'Custom quote')}</h2><p class="small">For ${esc(quote.customer_name || 'customer')} • ${esc(quote.request_type || 'custom request')}</p></div><span class="status-note">Revision ${esc(quote.version_number||'—')} · ${esc(quote.share_status || 'active')}</span></div><div class="quote-preview-total"><span>Planning total</span><strong>${esc(quote.quote_total_label || '—')}</strong></div><h3>Scope notes</h3><pre class="quote-preview-scope">${esc(quote.scope_summary || 'No scope notes were added yet.')}</pre>${batchTermsHtml(quote)}<h3>Quote estimate details</h3>${(quote.line_items || []).length ? `<div class="admin-table-wrap quote-preview-lines"><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${quote.line_items.map((line) => `<tr><td>${esc(line.line_label || line.line_type || 'Quote item')}<br><span class="small">${esc(line.line_type || '')}${line.is_taxable ? ' • taxable' : ''}</span></td><td>${esc(line.quantity || 1)}</td><td>${esc(line.line_amount_label || '—')}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small">Line items have not been added yet.</p>`}<div class="quote-preview-breakdown small"><div>Materials: <strong>${esc(quote.material_cost_label || '—')}</strong></div><div>Labour: <strong>${esc(quote.labor_cost_label || '—')}</strong></div><div>Pickup/shipping estimate: <strong>${esc(quote.pickup_shipping_label || '—')}</strong></div><div>Tax estimate: <strong>${esc(quote.tax_estimate_label || '—')}</strong></div></div><h3>Payment planning</h3>${(quote.payment_candidates || []).length ? `<ul>${quote.payment_candidates.map((row) => `<li><strong>${esc(row.candidate_type || 'payment')}</strong>: ${esc(row.amount_label || '—')} <span class="small">${esc(row.description || '')}</span></li>`).join('')}</ul>` : `<p class="small">No deposit or invoice candidate has been prepared yet.</p>`}<p class="small">Planned deposit: <strong>${esc(quote.deposit_plan?.deposit_label||'Requires review')}</strong> · Planned remainder: <strong>${esc(quote.deposit_plan?.remaining_label||'Requires review')}</strong>. Payment values are planning values. Nothing is charged from this page. If accepted, Devil n Dove still reviews the payment request/order draft before sending anything billable.</p>${closed ? `<div class="status-note">Response recorded: ${esc(quote.accepted_at ? 'accepted' : quote.declined_at ? 'declined' : quote.share_status)}</div>` : `<label>Your note, optional<textarea class="input" id="quotePreviewNote" rows="4" placeholder="Add any changes, questions, pickup/shipping notes, or timing notes."></textarea></label><div class="quote-preview-actions"><button class="btn primary" type="button" data-quote-response="accept">Accept planning quote</button><button class="btn" type="button" data-quote-response="request_change">Request changes</button><button class="btn" type="button" data-quote-response="decline">Decline / not now</button></div>`}<div id="quotePreviewMessage" class="status-note" style="display:none;margin-top:12px"></div></div>`;
  }
  async function load() {
    if (!token) { mount.textContent = 'Missing quote token.'; return; }
    try { const response = await fetch(`/api/custom-request-quote?token=${encodeURIComponent(token)}`); const data = await response.json().catch(() => null); if (!response.ok || !data?.ok) throw new Error(data?.error || 'Quote could not be loaded.'); render(data); }
    catch (error) { mount.innerHTML = `<p class="status-note" style="color:#b00020">${esc(error.message || 'Quote could not be loaded.')}</p>`; }
  }
  async function respond(action) {
    if(busy||!revision)return;
    busy=true;mount.querySelectorAll('[data-quote-response]').forEach(b=>b.disabled=true);
    try {
      setMessage('Saving your response...');
      const response = await fetch('/api/custom-request-quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action, revision, customer_response_note: document.getElementById('quotePreviewNote')?.value || '' }) });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'Response could not be saved.');
      render(data);
      setMessage(data.message || 'Response saved.');
    } catch (error) { setMessage(error.message || 'Response could not be saved.', true); }finally{busy=false;mount.querySelectorAll('[data-quote-response]').forEach(b=>b.disabled=false);}
  }
  mount.addEventListener('click', (event) => { const button = event.target.closest('[data-quote-response]'); if (button) respond(button.getAttribute('data-quote-response')); });
  load();
});
