// Storage layer. Postgres in production (DATABASE_URL), embedded Postgres (PGlite) locally.
// Same SQL either way, so there is one code path.
import crypto from 'node:crypto';

let client;

export async function initDb() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    // TLS is controlled by the URL itself (e.g. ?sslmode=require for an external host).
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    client = { query: (sql, params) => pool.query(sql, params) };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    // On Vercel without a database the only writable folder is /tmp, and it does not last: add DATABASE_URL.
    if (process.env.VERCEL) console.warn('DATABASE_URL is not set: data will not persist. Add a Postgres database.');
    const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? '/tmp/pglite' : './data/pglite');
    (await import('node:fs')).mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    await db.waitReady;
    client = { query: (sql, params) => db.query(sql, params) };
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      api_key TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL DEFAULT '',
      client_email TEXT NOT NULL DEFAULT '',
      intro TEXT NOT NULL DEFAULT '',
      sections JSONB NOT NULL DEFAULT '[]',
      line_items JSONB NOT NULL DEFAULT '[]',
      currency TEXT NOT NULL DEFAULT 'USD',
      valid_until TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      view_count INTEGER NOT NULL DEFAULT 0,
      last_viewed_at TIMESTAMPTZ,
      signed_name TEXT,
      responded_at TIMESTAMPTZ,
      client_comment TEXT,
      created_via TEXT NOT NULL DEFAULT 'web',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS events (
      id SERIAL PRIMARY KEY,
      proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
}

export const q = (sql, params = []) => client.query(sql, params);
export const one = async (sql, params) => (await q(sql, params)).rows[0] || null;
export const all = async (sql, params) => (await q(sql, params)).rows;

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
export const token = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// ---------- passwords ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// ---------- users ----------
export async function createUser({ email, name, company = '', password }) {
  const user = {
    id: newId('usr'),
    email: email.trim().toLowerCase(),
    name: name.trim(),
    company: company.trim(),
    password_hash: hashPassword(password),
    api_key: `pk_${token(18)}`,
  };
  await q(
    `INSERT INTO users (id,email,name,company,password_hash,api_key) VALUES ($1,$2,$3,$4,$5,$6)`,
    [user.id, user.email, user.name, user.company, user.password_hash, user.api_key],
  );
  return user;
}
export const userByEmail = (email) => one(`SELECT * FROM users WHERE email=$1`, [email.trim().toLowerCase()]);
export const userByKey = (key) => one(`SELECT * FROM users WHERE api_key=$1`, [key]);
export const userBySession = (t) =>
  one(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1`, [t]);
export async function createSession(userId) {
  const t = token(32);
  await q(`INSERT INTO sessions (token,user_id) VALUES ($1,$2)`, [t, userId]);
  return t;
}
export const deleteSession = (t) => q(`DELETE FROM sessions WHERE token=$1`, [t]);

// ---------- proposals ----------
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function cleanSections(sections) {
  return (Array.isArray(sections) ? sections : [])
    .map((s) => ({ heading: String(s?.heading ?? '').slice(0, 200), body: String(s?.body ?? '').slice(0, 20000) }))
    .filter((s) => s.heading || s.body);
}
export function cleanItems(items) {
  return (Array.isArray(items) ? items : [])
    .map((i) => ({
      description: String(i?.description ?? '').slice(0, 500),
      quantity: Math.max(0, num(i?.quantity, 1)),
      unit_price: Math.max(0, num(i?.unit_price, 0)),
      optional: Boolean(i?.optional),
    }))
    .filter((i) => i.description);
}
export function totals(p) {
  const items = p.line_items || [];
  const required = items.filter((i) => !i.optional).reduce((s, i) => s + i.quantity * i.unit_price, 0);
  const optional = items.filter((i) => i.optional).reduce((s, i) => s + i.quantity * i.unit_price, 0);
  return { total: Math.round(required * 100) / 100, optional: Math.round(optional * 100) / 100 };
}

function validDate(d) {
  if (!d) return null;
  const s = String(d).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null;
}

export async function createProposal(userId, data, via = 'web') {
  const id = newId('prp');
  const slug = token(9);
  await q(
    `INSERT INTO proposals (id,user_id,slug,title,client_name,client_email,intro,sections,line_items,currency,valid_until,created_via)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id, userId, slug,
      String(data.title || 'Untitled proposal').slice(0, 200),
      String(data.client_name || '').slice(0, 200),
      String(data.client_email || '').slice(0, 200),
      String(data.intro || '').slice(0, 20000),
      JSON.stringify(cleanSections(data.sections)),
      JSON.stringify(cleanItems(data.line_items)),
      String(data.currency || 'USD').toUpperCase().slice(0, 3),
      validDate(data.valid_until),
      via,
    ],
  );
  await logEvent(id, 'created', via === 'mcp' ? 'Drafted by Claude' : 'Created in Pitchlink');
  return getProposal(userId, id);
}

export async function getProposal(userId, id) {
  return one(`SELECT * FROM proposals WHERE id=$1 AND user_id=$2`, [id, userId]);
}
export const proposalBySlug = (slug) =>
  one(`SELECT p.*, u.name AS owner_name, u.company AS owner_company, u.email AS owner_email
       FROM proposals p JOIN users u ON u.id=p.user_id WHERE p.slug=$1`, [slug]);

export const listProposals = (userId, status) =>
  status
    ? all(`SELECT * FROM proposals WHERE user_id=$1 AND status=$2 ORDER BY updated_at DESC`, [userId, status])
    : all(`SELECT * FROM proposals WHERE user_id=$1 ORDER BY updated_at DESC`, [userId]);

const EDITABLE = ['title', 'client_name', 'client_email', 'intro', 'currency', 'valid_until', 'sections', 'line_items'];

export async function updateProposal(userId, id, patch, via = 'web') {
  const p = await getProposal(userId, id);
  if (!p) return null;
  if (p.status === 'accepted') throw new Error('This proposal has been signed by the client and is locked.');
  const sets = [];
  const vals = [];
  for (const key of EDITABLE) {
    if (patch[key] === undefined) continue;
    let v = patch[key];
    if (key === 'sections') v = JSON.stringify(cleanSections(v));
    else if (key === 'line_items') v = JSON.stringify(cleanItems(v));
    else if (key === 'valid_until') v = validDate(v);
    else if (key === 'currency') v = String(v).toUpperCase().slice(0, 3);
    else v = String(v).slice(0, 20000);
    vals.push(v);
    sets.push(`${key}=$${vals.length}`);
  }
  if (!sets.length) return p;
  vals.push(id, userId);
  await q(`UPDATE proposals SET ${sets.join(',')}, updated_at=now() WHERE id=$${vals.length - 1} AND user_id=$${vals.length}`, vals);
  await logEvent(id, 'edited', via === 'mcp' ? 'Edited by Claude' : 'Edited in Pitchlink');
  return getProposal(userId, id);
}

export async function setStatus(userId, id, status) {
  const p = await getProposal(userId, id);
  if (!p) return null;
  if (status === 'sent' && p.status === 'draft') {
    await q(`UPDATE proposals SET status='sent', updated_at=now() WHERE id=$1`, [id]);
    await logEvent(id, 'published', 'Published, share link is live');
  } else if (status === 'draft' && ['sent', 'viewed', 'declined'].includes(p.status)) {
    await q(`UPDATE proposals SET status='draft', signed_name=NULL, client_comment=NULL, responded_at=NULL, updated_at=now() WHERE id=$1`, [id]);
    await logEvent(id, 'unpublished', p.status === 'declined' ? 'Reopened for revision' : 'Moved back to draft, link paused');
  }
  return getProposal(userId, id);
}

export async function deleteProposal(userId, id) {
  const r = await q(`DELETE FROM proposals WHERE id=$1 AND user_id=$2`, [id, userId]);
  return (r.rowCount ?? r.affectedRows ?? 0) > 0;
}

export async function recordView(p) {
  await q(
    `UPDATE proposals SET view_count=view_count+1, last_viewed_at=now(),
       status=CASE WHEN status='sent' THEN 'viewed' ELSE status END WHERE id=$1`,
    [p.id],
  );
  if (p.view_count === 0) await logEvent(p.id, 'viewed', 'Client opened the proposal for the first time');
}

export async function respond(p, { decision, name, comment }) {
  if (!['sent', 'viewed'].includes(p.status)) throw new Error('This proposal is not open for a response.');
  const status = decision === 'accept' ? 'accepted' : 'declined';
  await q(
    `UPDATE proposals SET status=$1, signed_name=$2, client_comment=$3, responded_at=now(), updated_at=now() WHERE id=$4`,
    [status, String(name || '').slice(0, 200), String(comment || '').slice(0, 2000), p.id],
  );
  await logEvent(p.id, status, status === 'accepted' ? `Signed by ${name}` : `Declined by ${name || 'client'}`);
}

export const logEvent = (proposalId, kind, detail) =>
  q(`INSERT INTO events (proposal_id,kind,detail) VALUES ($1,$2,$3)`, [proposalId, kind, detail]);
export const eventsFor = (proposalId) =>
  all(`SELECT * FROM events WHERE proposal_id=$1 ORDER BY created_at DESC, id DESC LIMIT 50`, [proposalId]);
