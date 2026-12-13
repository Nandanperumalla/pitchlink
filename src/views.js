import { esc, md, money } from './md.js';
import { totals } from './db.js';

const STATUS = {
  draft: ['Draft', 'gray'],
  sent: ['Published', 'blue'],
  viewed: ['Viewed', 'amber'],
  accepted: ['Signed', 'green'],
  declined: ['Declined', 'red'],
};
export const badge = (s) => `<span class="badge ${STATUS[s]?.[1] || 'gray'}">${STATUS[s]?.[0] || esc(s)}</span>`;

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ago = (d) => {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fmtDate(d);
};

const logo = `<a class="logo" href="/"><span class="mark">P</span>Pitchlink</a>`;

export function layout({ title, body, user, wide = false, bare = false }) {
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%234f46e5'/><text x='16' y='22' font-size='18' font-family='Arial' font-weight='700' fill='white' text-anchor='middle'>P</text></svg>">
<link rel="stylesheet" href="/style.css">
</head><body>
${bare ? '' : `<header class="top"><div class="wrap ${wide ? 'wide' : ''}">${logo}
<nav>${user ? `<a href="/app">Proposals</a><a href="/app/connect">Connect Claude</a><form method="post" action="/logout"><button class="link">Log out</button></form>` : `<a href="/login">Log in</a><a class="btn sm" href="/signup">Start free</a>`}</nav>
</div></header>`}
<main class="wrap ${wide ? 'wide' : ''}">${body}</main>
</body></html>`;
}

export const landing = () =>
  layout({
    title: 'Pitchlink: proposals your Claude writes and your clients sign',
    body: `
<section class="hero">
  <p class="eyebrow">For freelancers, agencies and consultants</p>
  <h1>Your Claude writes the proposal.<br>Pitchlink gets it signed.</h1>
  <p class="lead">Tell Claude about the deal in plain words. It drafts a full proposal with pricing straight into Pitchlink. You tweak it, publish one link, and see the moment your client opens it, signs it or pushes back.</p>
  <div class="row"><a class="btn" href="/signup">Create your account</a><a class="btn ghost" href="/login">Try the demo account</a></div>
  <p class="muted small">No AI inside Pitchlink, no AI bill. You bring the Claude plan you already pay for.</p>
</section>
<section class="grid3">
  <div class="card"><h3>1. Ask Claude</h3><p>"Write a proposal for Acme Coffee: brand refresh, 6 weeks, about $8k, optional social kit."</p></div>
  <div class="card"><h3>2. Edit in Pitchlink</h3><p>The draft lands in your dashboard. Fix a price, reword a section, set an expiry date, publish.</p></div>
  <div class="card"><h3>3. Client signs</h3><p>Your client opens a clean branded page, accepts with a typed signature, or declines with a note. You see every view.</p></div>
</section>
<section class="card why">
  <h3>Why not just paste Claude's text into an email?</h3>
  <ul>
    <li><b>It stays live.</b> One link your client can open on any device, long after the chat ends.</li>
    <li><b>You know where the deal is.</b> Draft, published, viewed, signed, declined, with timestamps.</li>
    <li><b>It gets signed.</b> Typed-name acceptance with date and record, no PDF back-and-forth.</li>
    <li><b>Claude can follow up.</b> Ask "which proposals were viewed but not signed?" and Claude reads it back from Pitchlink.</li>
  </ul>
</section>`,
  });

export const authPage = ({ mode, error = '', values = {} }) =>
  layout({
    title: mode === 'login' ? 'Log in · Pitchlink' : 'Sign up · Pitchlink',
    body: `
<div class="auth card">
  <h2>${mode === 'login' ? 'Log in' : 'Create your Pitchlink account'}</h2>
  ${error ? `<p class="error">${esc(error)}</p>` : ''}
  <form method="post" action="/${mode}">
    ${mode === 'signup' ? `
    <label>Your name<input name="name" required value="${esc(values.name)}"></label>
    <label>Business name <span class="muted">(shown to clients)</span><input name="company" value="${esc(values.company)}"></label>` : ''}
    <label>Email<input name="email" type="email" required value="${esc(values.email)}"></label>
    <label>Password<input name="password" type="password" required minlength="6"></label>
    <button class="btn full">${mode === 'login' ? 'Log in' : 'Create account'}</button>
  </form>
  ${mode === 'login'
    ? `<p class="demo">Demo account: <code>demo@pitchlink.app</code> / <code>demo1234</code></p><p class="muted small">New here? <a href="/signup">Create an account</a></p>`
    : `<p class="muted small">Already have one? <a href="/login">Log in</a></p>`}
</div>`,
  });

export function dashboard({ user, proposals, base }) {
  const stats = {
    open: proposals.filter((p) => ['sent', 'viewed'].includes(p.status)).length,
    signed: proposals.filter((p) => p.status === 'accepted'),
  };
  const won = stats.signed.reduce((s, p) => s + totals(p).total, 0);
  const rows = proposals
    .map((p) => {
      const t = totals(p);
      return `<a class="prow" href="/app/p/${p.id}">
  <div><div class="ptitle">${esc(p.title)}</div><div class="muted small">${esc(p.client_name || 'No client yet')} · updated ${ago(p.updated_at)}${p.created_via === 'mcp' ? ' · <span class="claude">✦ drafted by Claude</span>' : ''}</div></div>
  <div class="pmeta"><span class="amount">${money(t.total, p.currency)}</span>${badge(p.status)}<span class="muted small">${p.view_count} view${p.view_count === 1 ? '' : 's'}</span></div>
</a>`;
    })
    .join('');
  return layout({
    title: 'Proposals · Pitchlink',
    user,
    body: `
<div class="dhead">
  <div><h1>Proposals</h1><p class="muted">${esc(user.company || user.name)}</p></div>
  <form method="post" action="/app/new"><button class="btn ghost">+ Blank proposal</button></form>
</div>
<div class="stats">
  <div class="stat"><b>${proposals.length}</b><span>proposals</span></div>
  <div class="stat"><b>${stats.open}</b><span>waiting on client</span></div>
  <div class="stat"><b>${stats.signed.length}</b><span>signed</span></div>
  <div class="stat"><b>${money(won, stats.signed[0]?.currency || 'USD')}</b><span>signed value</span></div>
</div>
${proposals.length ? `<div class="list" id="list" data-fp="${esc(fingerprint(proposals))}">${rows}</div>` : `
<div class="card empty" id="list" data-fp="">
  <h3>No proposals yet. Ask Claude for one.</h3>
  <p>Connect Pitchlink to Claude once, then type something like:</p>
  <blockquote>Write a proposal in Pitchlink for Acme Coffee: brand refresh with logo, colours and packaging, 6 weeks, around $8,000. Add an optional social media kit for $1,200.</blockquote>
  <a class="btn" href="/app/connect">Connect Claude</a>
</div>`}
<p class="muted small live">● Live: new proposals from Claude appear here automatically.</p>
<script>
setInterval(async () => {
  try {
    const r = await fetch('/api/fingerprint'); if (!r.ok) return;
    const { fp } = await r.json();
    if (fp !== document.getElementById('list').dataset.fp) location.reload();
  } catch {}
}, 3000);
</script>`,
  });
}

export const fingerprint = (ps) => ps.map((p) => `${p.id}:${new Date(p.updated_at).getTime()}:${p.status}:${p.view_count}`).join('|');

export function connectPage({ user, base }) {
  const url = `${base}/mcp/${user.api_key}`;
  return layout({
    title: 'Connect Claude · Pitchlink',
    user,
    body: `
<h1>Connect Claude to Pitchlink</h1>
<p class="lead">Do this once. After that, anything you ask Claude to "put in Pitchlink" shows up in your dashboard.</p>
<div class="card">
  <h3>Your private connector link</h3>
  <div class="copyrow"><input readonly id="mcp" value="${esc(url)}"><button class="btn sm" onclick="navigator.clipboard.writeText(document.getElementById('mcp').value);this.textContent='Copied'">Copy</button></div>
  <p class="muted small">This link is tied to your account. Treat it like a password.</p>
</div>
<div class="grid2">
  <div class="card">
    <h3>Claude.ai or Claude desktop app</h3>
    <ol>
      <li>Open <b>Settings → Connectors</b>.</li>
      <li>Click <b>Add custom connector</b>.</li>
      <li>Name it <b>Pitchlink</b> and paste the link above as the URL. Click <b>Add</b>.</li>
      <li>In a new chat, turn Pitchlink on in the tools menu, then ask: <i>"Write a proposal in Pitchlink for …"</i></li>
    </ol>
  </div>
  <div class="card">
    <h3>Claude Code</h3>
    <pre>claude mcp add --transport http pitchlink ${esc(url)}</pre>
    <h3>What Claude can do</h3>
    <ul class="tools">
      <li><code>create_proposal</code> draft a full proposal with pricing</li>
      <li><code>list_proposals</code> see status, views and signatures</li>
      <li><code>get_proposal</code> read one proposal and its activity</li>
      <li><code>update_proposal</code> rewrite sections or prices</li>
    </ul>
  </div>
</div>`,
  });
}

export function editor({ user, p, events, base }) {
  const data = {
    id: p.id, title: p.title, client_name: p.client_name, client_email: p.client_email, intro: p.intro,
    sections: p.sections, line_items: p.line_items, currency: p.currency,
    valid_until: p.valid_until || '',
    status: p.status, share_url: `${base}/p/${p.slug}`, updated_at: p.updated_at,
  };
  const locked = p.status === 'accepted';
  return layout({
    title: `${p.title} · Pitchlink`,
    user,
    wide: true,
    body: `
<a class="back" href="/app">← All proposals</a>
<div class="editor-grid">
  <div>
    <div class="dhead"><div><h1 id="h-title">${esc(p.title)}</h1><div>${badge(p.status)} ${p.created_via === 'mcp' ? '<span class="claude small">✦ drafted by Claude</span>' : ''}</div></div>
      <div class="savestate muted small" id="savestate">${locked ? 'Signed proposals are locked' : 'All changes saved'}</div></div>
    ${locked ? `<div class="notice green">Signed by <b>${esc(p.signed_name)}</b> on ${fmtDate(p.responded_at)}.${p.client_comment ? ` Note: “${esc(p.client_comment)}”` : ''}</div>` : ''}
    ${p.status === 'declined' ? `<div class="notice red">Declined by ${esc(p.signed_name || 'client')} on ${fmtDate(p.responded_at)}.${p.client_comment ? ` Reason: “${esc(p.client_comment)}”` : ''} Edit it and publish again to send a revised version.</div>` : ''}
    <fieldset id="form" ${locked ? 'disabled' : ''}>
      <div class="card">
        <label>Title<input data-k="title"></label>
        <div class="grid2 tight">
          <label>Client<input data-k="client_name" placeholder="Acme Coffee"></label>
          <label>Client email<input data-k="client_email" type="email" placeholder="optional"></label>
          <label>Currency<input data-k="currency" maxlength="3"></label>
          <label>Valid until<input data-k="valid_until" type="date"></label>
        </div>
        <label>Intro note to the client<textarea data-k="intro" rows="4"></textarea></label>
      </div>
      <h3>Sections</h3>
      <div id="sections"></div>
      <button type="button" class="btn ghost sm" id="add-section">+ Add section</button>
      <h3>Pricing</h3>
      <div class="card">
        <table class="items"><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Optional</th><th class="r">Amount</th><th></th></tr></thead><tbody id="items"></tbody></table>
        <button type="button" class="btn ghost sm" id="add-item">+ Add line</button>
        <div class="totals" id="totals"></div>
      </div>
    </fieldset>
  </div>
  <aside>
    <div class="card sticky">
      <h3>Share</h3>
      ${p.status === 'draft'
        ? `<p class="muted small">This is a draft. Your client can't see it until you publish.</p><button class="btn full" id="publish">Publish proposal</button>`
        : `<div class="copyrow"><input readonly id="share" value="${esc(data.share_url)}"><button class="btn sm" onclick="navigator.clipboard.writeText(document.getElementById('share').value);this.textContent='Copied'">Copy</button></div>
           <a class="btn ghost full" href="${esc(data.share_url)}" target="_blank">Open client page ↗</a>
           ${['sent', 'viewed', 'declined'].includes(p.status) ? `<button class="link small" id="unpublish">${p.status === 'declined' ? 'Revise and re-publish' : 'Pause link (back to draft)'}</button>` : ''}`}
      <a class="btn ghost full" href="/app/p/${p.id}/preview" target="_blank">Preview as client</a>
      <h3>Activity</h3>
      <div class="muted small">${p.view_count} view${p.view_count === 1 ? '' : 's'}${p.last_viewed_at ? `, last ${ago(p.last_viewed_at)}` : ''}</div>
      <ul class="activity">${events.map((e) => `<li><span>${esc(e.detail)}</span><time>${ago(e.created_at)}</time></li>`).join('')}</ul>
      ${locked ? '' : `<button class="link danger small" id="delete">Delete proposal</button>`}
    </div>
  </aside>
</div>
<script>window.PROPOSAL = ${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script src="/editor.js"></script>`,
  });
}

export function publicProposal({ p, preview = false, justResponded = false }) {
  const t = totals(p);
  const from = p.owner_company || p.owner_name;
  const open = ['sent', 'viewed'].includes(p.status) && !preview;
  const expired = p.valid_until && new Date(p.valid_until) < new Date(new Date().toDateString());
  const items = p.line_items
    .map((i) => `<tr class="${i.optional ? 'opt' : ''}"><td>${esc(i.description)}${i.optional ? ' <span class="badge gray">optional</span>' : ''}</td><td class="r">${i.quantity}</td><td class="r">${money(i.unit_price, p.currency)}</td><td class="r">${money(i.quantity * i.unit_price, p.currency)}</td></tr>`)
    .join('');
  return layout({
    title: `${p.title} · proposal from ${from}`,
    bare: true,
    body: `
${preview ? '<div class="preview-bar">Preview: this is what your client sees. Views are not counted.</div>' : ''}
<article class="doc">
  <header class="doc-head">
    <div class="from">${esc(from)}</div>
    <h1>${esc(p.title)}</h1>
    <div class="muted">Prepared for <b>${esc(p.client_name || 'you')}</b> · ${fmtDate(p.updated_at)}${p.valid_until ? ` · valid until ${fmtDate(p.valid_until)}` : ''}</div>
  </header>
  ${justResponded ? `<div class="notice ${p.status === 'accepted' ? 'green' : 'red'}">${p.status === 'accepted' ? `Thank you, ${esc(p.signed_name)}. The proposal is signed and ${esc(from)} has been notified.` : 'Thanks for letting us know. Your note has been sent.'}</div>` : ''}
  <div class="prose">${md(p.intro)}</div>
  ${p.sections.map((s) => `<section><h2>${esc(s.heading)}</h2><div class="prose">${md(s.body)}</div></section>`).join('')}
  ${p.line_items.length ? `<section><h2>Investment</h2>
  <table class="price"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Unit</th><th class="r">Amount</th></tr></thead><tbody>${items}</tbody>
  <tfoot><tr><td colspan="3">Total</td><td class="r">${money(t.total, p.currency)}</td></tr>${t.optional ? `<tr class="opt"><td colspan="3">Optional add-ons</td><td class="r">${money(t.optional, p.currency)}</td></tr>` : ''}</tfoot></table></section>` : ''}
  <section class="sign">
  ${p.status === 'accepted' ? `<div class="signed"><div class="sig">${esc(p.signed_name)}</div><div class="muted small">Accepted electronically on ${fmtDate(p.responded_at)}</div></div>`
    : p.status === 'declined' ? `<p class="muted">This proposal was declined on ${fmtDate(p.responded_at)}.</p>`
    : open && expired ? `<p class="muted">This proposal expired on ${fmtDate(p.valid_until)}. Contact ${esc(from)} for an updated version.</p>`
    : open ? `<h2>Accept this proposal</h2>
    <form method="post" action="/p/${esc(p.slug)}/respond" class="signform">
      <label>Type your full name to sign<input name="name" required placeholder="Full name" autocomplete="name"></label>
      <label>Note <span class="muted">(optional)</span><textarea name="comment" rows="2"></textarea></label>
      <label class="check"><input type="checkbox" name="agree" required> I accept this proposal for ${money(t.total, p.currency)} and agree to the terms above.</label>
      <div class="row"><button class="btn" name="decision" value="accept">Accept and sign</button>
      <button class="btn ghost" name="decision" value="decline" formnovalidate onclick="if(!this.form.name.value){this.form.name.value='Client'}">Decline</button></div>
    </form>` : preview ? '<p class="muted">Your client will see Accept and Decline buttons here.</p>' : ''}
  </section>
  <footer class="doc-foot muted small">Sent with <a href="/">Pitchlink</a></footer>
</article>`,
  });
}

export const notFound = (msg = 'This page does not exist.') =>
  layout({ title: 'Not found · Pitchlink', body: `<div class="card empty"><h2>Not found</h2><p>${esc(msg)}</p><a class="btn" href="/">Go home</a></div>` });
