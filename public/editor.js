// Proposal editor: autosaves every change to /api/proposals/:id.
(() => {
  const P = window.PROPOSAL;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => {
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: P.currency || 'USD' }).format(n); }
    catch { return `${P.currency} ${Number(n).toFixed(2)}`; }
  };
  const state = $('#savestate');
  const locked = $('#form').disabled;

  // simple fields
  document.querySelectorAll('[data-k]').forEach((el) => {
    el.value = P[el.dataset.k] ?? '';
    el.addEventListener('input', () => {
      P[el.dataset.k] = el.dataset.k === 'currency' ? el.value.toUpperCase() : el.value;
      if (el.dataset.k === 'title') $('#h-title').textContent = el.value || 'Untitled proposal';
      if (el.dataset.k === 'currency') renderItems();
      save();
    });
  });

  // sections
  function renderSections() {
    $('#sections').innerHTML = P.sections.map((s, i) => `
      <div class="card section" data-i="${i}">
        <div class="section-head"><input class="sh" value="${esc(s.heading)}" placeholder="Section heading">
          <span class="tools"><button type="button" class="link" data-act="up" title="Move up">↑</button><button type="button" class="link" data-act="down" title="Move down">↓</button><button type="button" class="link danger" data-act="del" title="Remove">✕</button></span></div>
        <textarea class="sb" rows="${Math.min(14, Math.max(3, s.body.split('\n').length + 1))}" placeholder="Write this section. **bold**, - bullets">${esc(s.body)}</textarea>
      </div>`).join('');
  }
  $('#sections').addEventListener('input', (e) => {
    const i = +e.target.closest('.section').dataset.i;
    if (e.target.classList.contains('sh')) P.sections[i].heading = e.target.value;
    if (e.target.classList.contains('sb')) P.sections[i].body = e.target.value;
    save();
  });
  $('#sections').addEventListener('click', (e) => {
    const act = e.target.dataset.act; if (!act) return;
    const i = +e.target.closest('.section').dataset.i;
    if (act === 'del') P.sections.splice(i, 1);
    if (act === 'up' && i > 0) [P.sections[i - 1], P.sections[i]] = [P.sections[i], P.sections[i - 1]];
    if (act === 'down' && i < P.sections.length - 1) [P.sections[i + 1], P.sections[i]] = [P.sections[i], P.sections[i + 1]];
    renderSections(); save();
  });
  $('#add-section').onclick = () => { P.sections.push({ heading: 'New section', body: '' }); renderSections(); save(); };

  // line items
  function renderItems() {
    $('#items').innerHTML = P.line_items.map((it, i) => `
      <tr data-i="${i}">
        <td><input data-f="description" value="${esc(it.description)}"></td>
        <td><input data-f="quantity" type="number" min="0" step="any" value="${it.quantity}" class="num"></td>
        <td><input data-f="unit_price" type="number" min="0" step="any" value="${it.unit_price}" class="num wide"></td>
        <td class="c"><input data-f="optional" type="checkbox" ${it.optional ? 'checked' : ''}></td>
        <td class="r amt">${money(it.quantity * it.unit_price)}</td>
        <td><button type="button" class="link danger" data-del>✕</button></td>
      </tr>`).join('');
    renderTotals();
  }
  function renderTotals() {
    const req = P.line_items.filter((i) => !i.optional).reduce((s, i) => s + i.quantity * i.unit_price, 0);
    const opt = P.line_items.filter((i) => i.optional).reduce((s, i) => s + i.quantity * i.unit_price, 0);
    $('#totals').innerHTML = `<div><span>Total</span><b>${money(req)}</b></div>${opt ? `<div class="muted"><span>Optional add-ons</span><span>${money(opt)}</span></div>` : ''}`;
  }
  $('#items').addEventListener('input', (e) => {
    const tr = e.target.closest('tr'); const it = P.line_items[+tr.dataset.i]; const f = e.target.dataset.f;
    if (f === 'optional') it.optional = e.target.checked;
    else if (f === 'description') it.description = e.target.value;
    else it[f] = Math.max(0, Number(e.target.value) || 0);
    $('.amt', tr).textContent = money(it.quantity * it.unit_price);
    renderTotals(); save();
  });
  $('#items').addEventListener('click', (e) => {
    if (!('del' in e.target.dataset)) return;
    P.line_items.splice(+e.target.closest('tr').dataset.i, 1); renderItems(); save();
  });
  $('#add-item').onclick = () => { P.line_items.push({ description: 'New item', quantity: 1, unit_price: 0, optional: false }); renderItems(); save(); };

  // autosave (debounced)
  let timer;
  function save() {
    if (locked) return;
    state.textContent = 'Saving…';
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const body = { title: P.title, client_name: P.client_name, client_email: P.client_email, intro: P.intro,
        sections: P.sections, line_items: P.line_items, currency: P.currency, valid_until: P.valid_until || null };
      try {
        const r = await fetch(`/api/proposals/${P.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Save failed');
        P.updated_at = j.updated_at;
        state.textContent = 'All changes saved';
      } catch (err) { state.textContent = '⚠ ' + err.message; }
    }, 500);
  }

  // actions
  const post = (url, method = 'POST') => fetch(url, { method }).then((r) => { if (!r.ok) throw new Error(); return r; });
  $('#publish')?.addEventListener('click', async () => {
    clearTimeout(timer); await flush(); await post(`/api/proposals/${P.id}/publish`); location.reload();
  });
  $('#unpublish')?.addEventListener('click', async () => { await post(`/api/proposals/${P.id}/unpublish`); location.reload(); });
  $('#delete')?.addEventListener('click', async () => {
    if (!confirm('Delete this proposal? Its client link stops working. This cannot be undone.')) return;
    await post(`/api/proposals/${P.id}`, 'DELETE'); location.href = '/app';
  });
  async function flush() {
    if (state.textContent === 'Saving…') {
      await fetch(`/api/proposals/${P.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: P.title, client_name: P.client_name, client_email: P.client_email, intro: P.intro,
          sections: P.sections, line_items: P.line_items, currency: P.currency, valid_until: P.valid_until || null }) });
    }
  }

  // If Claude edits this proposal while it's open, reload to show the change (only when no unsaved local edits).
  setInterval(async () => {
    if (state.textContent !== 'All changes saved') return;
    try {
      const r = await fetch(`/api/proposals/${P.id}`); if (!r.ok) return;
      const j = await r.json();
      if (new Date(j.updated_at).getTime() !== new Date(P.updated_at).getTime() || j.status !== P.status) location.reload();
    } catch {}
  }, 4000);

  renderSections();
  renderItems();
})();
