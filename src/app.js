import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from './db.js';
import * as v from './views.js';
import { mountMcp } from './mcp.js';
import { seedDemo } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COOKIE = 'pl_session';
const PROD = process.env.NODE_ENV === 'production';

// Cold starts can run in parallel on serverless hosts: retry setup once if two race.
try { await db.initDb(); await seedDemo(); }
catch (e) { console.warn('setup retry:', e.message); await db.initDb(); await seedDemo(); }

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: PROD ? '1h' : 0 }));

const baseUrl = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// ---------- sessions ----------
function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setSession(res, t) {
  res.append('Set-Cookie', `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${PROD ? '; Secure' : ''}`);
}
app.use(async (req, _res, next) => {
  const t = readCookie(req, COOKIE);
  req.user = t ? await db.userBySession(t) : null;
  next();
});
const page = (req, res, next) => (req.user ? next() : res.redirect('/login'));
const api = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Not logged in' }));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- MCP (for Claude) ----------
mountMcp(app, baseUrl);

// ---------- public ----------
app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/', (req, res) => (req.user ? res.redirect('/app') : res.send(v.landing())));
app.get('/login', (req, res) => res.send(v.authPage({ mode: 'login' })));
app.get('/signup', (req, res) => res.send(v.authPage({ mode: 'signup' })));

app.post('/login', wrap(async (req, res) => {
  const { email = '', password = '' } = req.body;
  const u = await db.userByEmail(email);
  if (!u || !db.checkPassword(password, u.password_hash))
    return res.status(401).send(v.authPage({ mode: 'login', error: 'Wrong email or password.', values: { email } }));
  setSession(res, await db.createSession(u.id));
  res.redirect('/app');
}));

app.post('/signup', wrap(async (req, res) => {
  const { email = '', password = '', name = '', company = '' } = req.body;
  const err =
    !/^\S+@\S+\.\S+$/.test(email) ? 'Enter a valid email.' :
    password.length < 6 ? 'Password must be at least 6 characters.' :
    !name.trim() ? 'Enter your name.' :
    (await db.userByEmail(email)) ? 'An account with this email already exists.' : '';
  if (err) return res.status(400).send(v.authPage({ mode: 'signup', error: err, values: { email, name, company } }));
  const u = await db.createUser({ email, password, name, company });
  setSession(res, await db.createSession(u.id));
  res.redirect('/app/connect');
}));

app.post('/logout', wrap(async (req, res) => {
  const t = readCookie(req, COOKIE);
  if (t) await db.deleteSession(t);
  res.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0`);
  res.redirect('/');
}));

// Client-facing proposal page
app.get('/p/:slug', wrap(async (req, res) => {
  const p = await db.proposalBySlug(req.params.slug);
  if (!p || p.status === 'draft') return res.status(404).send(v.notFound('This proposal is not available. It may have been withdrawn.'));
  const isOwner = req.user && req.user.id === p.user_id;
  if (!isOwner && !req.query.done) await db.recordView(p);
  res.send(v.publicProposal({ p: await db.proposalBySlug(req.params.slug), justResponded: !!req.query.done }));
}));

app.post('/p/:slug/respond', wrap(async (req, res) => {
  const p = await db.proposalBySlug(req.params.slug);
  if (!p || p.status === 'draft') return res.status(404).send(v.notFound());
  const { decision, name = '', comment = '', agree } = req.body;
  if (decision === 'accept' && (!name.trim() || !agree)) return res.redirect(`/p/${p.slug}`);
  if (p.valid_until && new Date(p.valid_until) < new Date(new Date().toDateString())) return res.redirect(`/p/${p.slug}`);
  try {
    await db.respond(p, { decision: decision === 'accept' ? 'accept' : 'decline', name: name.trim(), comment });
  } catch {
    /* already responded: just show the page */
  }
  res.redirect(`/p/${p.slug}?done=1`);
}));

// ---------- app (logged in) ----------
app.get('/app', page, wrap(async (req, res) => {
  res.send(v.dashboard({ user: req.user, proposals: await db.listProposals(req.user.id), base: baseUrl(req) }));
}));
app.get('/app/connect', page, (req, res) => res.send(v.connectPage({ user: req.user, base: baseUrl(req) })));
app.post('/app/new', page, wrap(async (req, res) => {
  const p = await db.createProposal(req.user.id, { title: 'Untitled proposal', currency: 'USD' });
  res.redirect(`/app/p/${p.id}`);
}));
app.get('/app/p/:id', page, wrap(async (req, res) => {
  const p = await db.getProposal(req.user.id, req.params.id);
  if (!p) return res.status(404).send(v.notFound());
  res.send(v.editor({ user: req.user, p, events: await db.eventsFor(p.id), base: baseUrl(req) }));
}));
app.get('/app/p/:id/preview', page, wrap(async (req, res) => {
  const p = await db.getProposal(req.user.id, req.params.id);
  if (!p) return res.status(404).send(v.notFound());
  const full = await db.proposalBySlug(p.slug);
  res.send(v.publicProposal({ p: full, preview: true }));
}));

// JSON API used by the editor
app.get('/api/fingerprint', api, wrap(async (req, res) => {
  res.json({ fp: v.fingerprint(await db.listProposals(req.user.id)) });
}));
app.get('/api/proposals/:id', api, wrap(async (req, res) => {
  const p = await db.getProposal(req.user.id, req.params.id);
  p ? res.json(p) : res.status(404).json({ error: 'Not found' });
}));
app.put('/api/proposals/:id', api, wrap(async (req, res) => {
  try {
    const p = await db.updateProposal(req.user.id, req.params.id, req.body, 'web');
    p ? res.json(p) : res.status(404).json({ error: 'Not found' });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
}));
app.post('/api/proposals/:id/publish', api, wrap(async (req, res) => {
  const p = await db.setStatus(req.user.id, req.params.id, 'sent');
  p ? res.json(p) : res.status(404).json({ error: 'Not found' });
}));
app.post('/api/proposals/:id/unpublish', api, wrap(async (req, res) => {
  const p = await db.setStatus(req.user.id, req.params.id, 'draft');
  p ? res.json(p) : res.status(404).json({ error: 'Not found' });
}));
app.delete('/api/proposals/:id', api, wrap(async (req, res) => {
  (await db.deleteProposal(req.user.id, req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

app.use((req, res) => res.status(404).send(v.notFound()));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).send(v.notFound('Something went wrong. Please try again.'));
});

export default app;
