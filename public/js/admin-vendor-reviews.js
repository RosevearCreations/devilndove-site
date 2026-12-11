// Release 448 — manufacturer provenance and Devil n Dove-authored purchased-item reviews.
(function () {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const text = (value) => String(value == null ? '' : value).trim();
  const esc = (value) => text(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
  const apiFetch = (url, options = {}) => window.DDAuth?.apiFetch ? window.DDAuth.apiFetch(url, options) : fetch(url, { credentials: 'same-origin', ...options });
  const state = { inventory: [], manufacturers: [], inventoryId: Number(new URLSearchParams(location.search).get('inventory_id') || 0) || 0, detail: null };

  async function readJson(response) {
    const type = text(response.headers?.get?.('content-type')).toLowerCase();
    if (!type.includes('application/json')) throw new Error(`HTTP ${response.status} did not return JSON.`);
    const payload = await response.json();
    if (!response.ok || payload?.ok === false) throw new Error(payload?.error || `HTTP ${response.status}`);
    return payload;
  }
  function message(value, error = false) {
    const node = byId('vendorReviewMessage'); if (!node) return;
    node.textContent = value || '';
    node.classList.toggle('is-error', Boolean(error));
    node.classList.toggle('is-success', Boolean(value && !error));
  }
  function renderItems() {
    const select = byId('vendorReviewItem'); if (!select) return;
    select.innerHTML = '<option value="">Choose Tool or Supply…</option>' + state.inventory.map((row) => {
      const maker = row.manufacturer_name ? ` • ${row.manufacturer_name}` : ' • manufacturer not linked';
      const reviews = Number(row.review_count || 0) ? ` • ${Number(row.review_count)} review(s)` : '';
      return `<option value="${Number(row.site_item_inventory_id)}" ${Number(row.site_item_inventory_id) === state.inventoryId ? 'selected' : ''}>${esc(`${row.item_name || row.external_key} [${row.source_type}]${maker}${reviews}`)}</option>`;
    }).join('');
  }
  function renderManufacturers(selectedId = 0) {
    const select = byId('manufacturerSelect'); if (!select) return;
    select.innerHTML = '<option value="">Create / enter below…</option>' + state.manufacturers.map((row) => `<option value="${Number(row.manufacturer_id)}" ${Number(row.manufacturer_id) === Number(selectedId) ? 'selected' : ''}>${esc(row.manufacturer_name)}</option>`).join('');
  }
  function clearReview() {
    byId('vendorReviewId').value = '';
    byId('reviewPlatform').value = 'amazon';
    byId('reviewVendor').value = '';
    byId('reviewExternalId').value = '';
    byId('reviewSourceUrl').value = '';
    byId('reviewExternalUrl').value = '';
    byId('reviewDate').value = '';
    byId('reviewRating').value = '';
    byId('reviewVerification').value = 'unverified';
    byId('reviewTitle').value = '';
    byId('reviewBody').value = '';
    byId('reviewPublication').value = 'private';
  }
  function fillReview(row) {
    byId('vendorReviewId').value = Number(row.inventory_vendor_review_id || 0) || '';
    byId('reviewPlatform').value = row.platform_code || 'other';
    byId('reviewVendor').value = row.vendor_name || '';
    byId('reviewExternalId').value = row.external_item_id || '';
    byId('reviewSourceUrl').value = row.source_url || '';
    byId('reviewExternalUrl').value = row.external_review_url || '';
    byId('reviewDate').value = text(row.review_date).slice(0, 10);
    byId('reviewRating').value = row.rating_value == null ? '' : row.rating_value;
    byId('reviewVerification').value = row.verification_status || 'unverified';
    byId('reviewTitle').value = row.review_title || '';
    byId('reviewBody').value = row.review_body || '';
    byId('reviewPublication').value = row.publication_status || 'private';
    byId('reviewCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // Build 739: review-author supplied public URLs only. No arbitrary HTML embeds.
  // A third-party player is loaded only after a deliberate owner click.
  function reviewVideo739(value) {
    let u; try { u = new URL(text(value)); } catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase(),parts=u.pathname.split('/').filter(Boolean);
    let id='';
    if (['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtu.be'].includes(host)) {
      id = host.endsWith('youtu.be') ? parts[0] : parts[0]==='watch'?u.searchParams.get('v'):
        ['shorts','embed','live'].includes(parts[0])?parts[1]:'';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id||'')) return null;
      return {platform:'YouTube',src:'https://www.youtube-nocookie.com/embed/'+id};
    }
    if (['instagram.com','www.instagram.com'].includes(host) &&
      ['reel','p','tv'].includes(parts[0]) && /^[A-Za-z0-9_-]{5,24}$/.test(parts[1]||'')) {
      return {platform:'Instagram',src:'https://www.instagram.com/'+parts[0]+'/'+parts[1]+'/embed/'};
    }
    if (['facebook.com','www.facebook.com','m.facebook.com'].includes(host) &&
      ((parts[0]==='watch' && /^\d{5,25}$/.test(u.searchParams.get('v')||'')) ||
       (parts.includes('videos') && /^\d{5,25}$/.test(parts.at(-1)||'')))) {
      const canonical='https://www.facebook.com'+u.pathname+
        (parts[0]==='watch'?'?v='+u.searchParams.get('v'):'');
      return {platform:'Facebook',src:'https://www.facebook.com/plugins/video.php?href='+encodeURIComponent(canonical)};
    }
    return null;
  }
  function mountVideo739(button) {
    const video=reviewVideo739(button.dataset.reviewVideo||'');
    const slot=button.closest('article')?.querySelector('[data-video-slot]');
    if(!video||!slot){button.textContent='Unsupported or private video link';button.disabled=true;return;}
    if(slot.firstElementChild){slot.replaceChildren();button.textContent='Load review video';return;}
    const frame=document.createElement('iframe');
    frame.src=video.src;frame.title=video.platform+' first-party equipment review';
    frame.loading='lazy';frame.referrerPolicy='no-referrer';
    frame.allow='encrypted-media; fullscreen; picture-in-picture';
    frame.setAttribute('allowfullscreen','');frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
    frame.style.cssText='width:100%;aspect-ratio:16/9;border:0;border-radius:12px;max-width:840px';
    slot.appendChild(frame);button.textContent='Unload third-party player';
  }
  function renderHistory(reviews) {
    const node = byId('reviewHistory'); if (!node) return;
    if (!reviews.length) { node.innerHTML = '<p class="small">No saved reviews for this item.</p>'; return; }
    node.innerHTML = reviews.map((row) => `<article class="card" style="margin-top:10px">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><strong>${esc(row.review_title || `${row.platform_code || 'local'} review`)}</strong><div class="small">${esc(row.manufacturer_name || 'Manufacturer not linked')} • ${esc(row.vendor_name || row.platform_code || 'local')}${row.external_item_id ? ` • ${esc(row.external_item_id)}` : ''}</div></div><div class="small">${row.rating_value == null ? '' : `${Number(row.rating_value)}/5 • `}${esc(row.verification_status)} • ${esc(row.publication_status)}</div></div>
      <p class="small">${esc(row.review_body).slice(0, 700)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="button" data-edit-review="${Number(row.inventory_vendor_review_id)}">Edit</button>${row.external_review_url ? `<a class="btn" href="${esc(row.external_review_url)}" target="_blank" rel="noopener noreferrer">Open external review</a>` : ''}${reviewVideo739(row.external_review_url) ? `<button class="btn" type="button" data-review-video="${esc(row.external_review_url)}">Load review video</button>` : ''}${row.source_url ? `<a class="btn" href="${esc(row.source_url)}" target="_blank" rel="noopener noreferrer">Open item source</a>` : ''}</div>
      <div data-video-slot style="margin-top:12px"></div>
    </article>`).join('');
    node.querySelectorAll('[data-review-video]').forEach(button=>
      button.addEventListener('click',()=>mountVideo739(button)));
    node.querySelectorAll('[data-edit-review]').forEach((button) => button.addEventListener('click', () => {
      const review = reviews.find((row) => Number(row.inventory_vendor_review_id) === Number(button.getAttribute('data-edit-review')));
      if (review) fillReview(review);
    }));
  }
  function renderDetail(payload) {
    state.detail = payload;
    state.manufacturers = Array.isArray(payload.manufacturers) ? payload.manufacturers : state.manufacturers;
    byId('manufacturerCard').hidden = false;
    byId('reviewCard').hidden = false;
    byId('reviewHistoryCard').hidden = false;
    const link = payload.manufacturer_link || null;
    renderManufacturers(link?.manufacturer_id || 0);
    byId('manufacturerName').value = link?.manufacturer_name || '';
    byId('manufacturerWebsite').value = link?.website_url || '';
    byId('manufacturerRelationship').value = link?.relationship_type || 'manufacturer';
    byId('manufacturerVerification').value = link?.verification_status || 'unverified';
    byId('manufacturerExternalId').value = link?.external_item_id || '';
    byId('manufacturerEvidence').value = link?.evidence_reference || '';
    renderHistory(Array.isArray(payload.reviews) ? payload.reviews : []);
    history.replaceState(null, '', `/admin/vendor-reviews/?inventory_id=${state.inventoryId}`);
  }
  async function loadIndex() {
    const q = text(byId('vendorReviewSearch')?.value);
    const payload = await readJson(await apiFetch(`/api/admin/inventory-vendor-reviews?limit=1000&q=${encodeURIComponent(q)}`, { method: 'GET', cache: 'no-store' }));
    state.inventory = Array.isArray(payload.inventory) ? payload.inventory : [];
    state.manufacturers = Array.isArray(payload.manufacturers) ? payload.manufacturers : [];
    renderItems(); renderManufacturers();
    message(`${state.inventory.length} active Tool/Supply Inventory items loaded. No marketplace was contacted.`);
    if (state.inventoryId && state.inventory.some((row) => Number(row.site_item_inventory_id) === state.inventoryId)) await loadDetail();
  }
  let purchaseEpoch=0;
  function clearPurchase(){++purchaseEpoch;const mount=byId('purchaseReview805');if(mount){mount.hidden=true;mount.replaceChildren();}}
  async function purchaseReview(){
    const itemId=state.inventoryId,epoch=++purchaseEpoch,mount=byId('purchaseReview805');
    if(!itemId||!mount)return;mount.hidden=false;mount.textContent='Loading purchase evidence…';
    try{
      const payload=await readJson(await apiFetch('/api/admin/inventory-vendor-reviews?review=purchasing&inventory_id='+itemId,{method:'GET',cache:'no-store'}));
      if(epoch!==purchaseEpoch||itemId!==state.inventoryId)return;
      const e=payload.purchasing_evidence;if(Number(e?.item_id)!==itemId)throw Error('Source item mismatch');
      const i=e.item||{},p=e.provenance,l=e.lifecycle,groups=Array.isArray(e.groups)?e.groups:[];
      const label=(value)=>value==null||value===''?'Not recorded':String(value);
      mount.innerHTML='<h3>Purchase review — '+esc(i.name)+'</h3><p>Recorded supplier: '+esc(label(i.supplier))+' · SKU: '+esc(label(i.sku))+'</p><p>Stock: '+esc(label(i.stock_quantity))+' '+esc(i.stock_unit||'')+' · Reorder list: '+(i.reorder_list?'Yes':'No')+'</p><p>Manufacturer: '+esc(label(p?.manufacturer_name))+' · '+esc(label(p?.verification_status))+'</p>'+(p?.evidence_reference?'<p>Source evidence: '+esc(p.evidence_reference)+'</p>':'<p>Manufacturer evidence not recorded.</p>')+(i.do_not_reuse||!i.active?'<p><strong>Do not reuse / inactive — review the source record before any purchase decision.</strong></p>':'')+(i.type==='tool'?'<p>Lifecycle: '+esc(label(l?.lifecycle_status))+' · Condition: '+esc(label(l?.condition_status))+' · Next service: '+esc(label(l?.next_service_at))+' · Replacement priority: '+esc(label(l?.replacement_priority))+'</p><a class="btn" href="/admin/tool-lifecycle/?site_item_inventory_id='+itemId+'">Review Tool Lifecycle</a>':'')+'<p><a href="/admin/inventory-operations/?site_item_inventory_id='+itemId+'">Open source Inventory</a> · <a href="/admin/inventory-replenishment/">Replenishment &amp; purchasing</a></p><h4>Recorded vendor reviews</h4>'+(groups.map(g=>'<p>'+esc(label(g.vendor_name))+' ('+esc(label(g.platform_code))+'): '+Number(g.review_count)+' records; '+Number(g.rated_verified_count)+' verified rated; mean '+(g.mean_verified_rating==null?'not recorded':Number(g.mean_verified_rating).toFixed(2)+'/5')+'</p>').join('')||'<p>No recorded reviews for this item.</p>')+(e.truncated?'<p>More groups exist; this view is bounded.</p>':'')+'<p>Before purchasing, compare a current quote, specifications, warranty, condition and delivery. Disclose samples, gifts, sponsorship or affiliate relationships when publishing. These are local records, not an endorsement, verified market price or safety clearance. No purchase is placed.</p>';
    }catch(error){if(epoch===purchaseEpoch&&itemId===state.inventoryId)mount.textContent='Purchase evidence unavailable: '+error.message;}
  }
  async function loadDetail() {
    if (!state.inventoryId) return;
    const selectedId=state.inventoryId;clearPurchase();
    message('Loading manufacturer/review provenance…');
    const payload = await readJson(await apiFetch(`/api/admin/inventory-vendor-reviews?inventory_id=${state.inventoryId}`, { method: 'GET', cache: 'no-store' }));
    if(selectedId!==state.inventoryId||Number(payload.item?.site_item_inventory_id)!==selectedId)return;
    renderDetail(payload);
    message(`Loaded ${payload.item?.item_name || 'Inventory item'}. Supplier and manufacturer remain separate authorities.`);
  }
  async function saveManufacturer() {
    if (!state.inventoryId) return;
    const selected = Number(byId('manufacturerSelect').value || 0) || 0;
    const body = {
      action: 'save_manufacturer', site_item_inventory_id: state.inventoryId,
      manufacturer_id: selected || null, manufacturer_name: byId('manufacturerName').value,
      website_url: byId('manufacturerWebsite').value, relationship_type: byId('manufacturerRelationship').value,
      verification_status: byId('manufacturerVerification').value, external_item_id: byId('manufacturerExternalId').value,
      evidence_reference: byId('manufacturerEvidence').value,
    };
    const button = byId('manufacturerSave'); button.disabled = true; message('Saving manufacturer provenance…');
    try { const payload = await readJson(await apiFetch('/api/admin/inventory-vendor-reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })); renderDetail(payload); message(payload.message || 'Manufacturer saved.'); }
    catch (error) { message(error.message || String(error), true); }
    finally { button.disabled = false; }
  }
  async function saveReview() {
    if (!state.inventoryId) return;
    const body = {
      action: 'save_review', site_item_inventory_id: state.inventoryId,
      inventory_vendor_review_id: Number(byId('vendorReviewId').value || 0) || null,
      manufacturer_id: Number(byId('manufacturerSelect').value || 0) || null,
      platform_code: byId('reviewPlatform').value, vendor_name: byId('reviewVendor').value,
      external_item_id: byId('reviewExternalId').value, source_url: byId('reviewSourceUrl').value,
      external_review_url: byId('reviewExternalUrl').value, review_date: byId('reviewDate').value,
      rating_value: byId('reviewRating').value, verification_status: byId('reviewVerification').value,
      review_title: byId('reviewTitle').value, review_body: byId('reviewBody').value,
      publication_status: byId('reviewPublication').value,
    };
    const button = byId('reviewSave'); button.disabled = true; message('Saving local Devil n Dove review…');
    try { const payload = await readJson(await apiFetch('/api/admin/inventory-vendor-reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })); renderDetail(payload); clearReview(); message(payload.message || 'Review saved.'); }
    catch (error) { message(error.message || String(error), true); }
    finally { button.disabled = false; }
  }
  function init() {
    byId('purchaseReview805Button')?.addEventListener('click',purchaseReview);
    byId('vendorReviewItem')?.addEventListener('change', async (event) => { clearPurchase();state.inventoryId = Number(event.target.value || 0);state.detail=null;clearReview();for(const id of ['manufacturerCard','reviewCard','reviewHistoryCard'])byId(id).hidden=true;if(state.inventoryId)try{await loadDetail();}catch(error){message(error.message,true);} });
    let searchTimer = null;
    byId('vendorReviewSearch')?.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadIndex().catch((error) => message(error.message || String(error), true)), 250); });
    byId('manufacturerSelect')?.addEventListener('change', () => { const row = state.manufacturers.find((item) => Number(item.manufacturer_id) === Number(byId('manufacturerSelect').value || 0)); if (row) { byId('manufacturerName').value = row.manufacturer_name || ''; byId('manufacturerWebsite').value = row.website_url || ''; } });
    byId('manufacturerSave')?.addEventListener('click', saveManufacturer);
    byId('reviewSave')?.addEventListener('click', saveReview);
    byId('reviewClear')?.addEventListener('click', clearReview);
    loadIndex().catch((error) => message(error.message || String(error), true));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
})();
