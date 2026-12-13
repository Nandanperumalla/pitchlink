// End-to-end check against a running server: BASE=http://localhost:3000 npm test
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:3000';
const KEY = process.env.KEY || 'pk_demo_volopay_review';
const ok = (m) => console.log('✓', m);

const client = new Client({ name: 'e2e', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${KEY}`)));
const { tools } = await client.listTools();
assert.deepEqual(tools.map((t) => t.name).sort(), ['create_proposal', 'get_proposal', 'list_proposals', 'update_proposal']);
ok('MCP lists 4 tools');

const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, r.content?.[0]?.text);
  return JSON.parse(r.content[0].text);
};
const created = await call('create_proposal', {
  title: 'Brand refresh for Acme Coffee',
  client_name: 'Acme Coffee',
  intro: 'Hi Sam,\n\nHere is our plan to refresh **Acme Coffee**.',
  sections: [{ heading: 'Scope', body: '- Logo\n- Colours\n- Packaging' }, { heading: 'Timeline', body: '6 weeks.' }],
  line_items: [{ description: 'Brand refresh', quantity: 1, unit_price: 8000 }, { description: 'Social kit', quantity: 1, unit_price: 1200, optional: true }],
  currency: 'USD',
  valid_until: '2099-01-31',
});
assert.equal(created.status, 'draft');
assert.equal(created.total, 'USD 8000.00');
ok(`create_proposal → ${created.id}`);

const updated = await call('update_proposal', { id: created.id, title: 'Brand refresh for Acme Coffee Co.' });
assert.equal(updated.title, 'Brand refresh for Acme Coffee Co.');
ok('update_proposal');

// Draft link must not be public yet
assert.equal((await fetch(created.share_url)).status, 404);
ok('draft is not public');

// Log in as the demo user and edit + publish in the app
const login = await fetch(`${BASE}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ email: 'demo@pitchlink.app', password: 'demo1234' }) });
assert.equal(login.status, 302);
const cookie = login.headers.get('set-cookie').split(';')[0];
const dash = await (await fetch(`${BASE}/app`, { headers: { cookie } })).text();
assert.ok(dash.includes('Acme Coffee Co.'));
ok('proposal appears on dashboard');

const put = await fetch(`${BASE}/api/proposals/${created.id}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ line_items: [{ description: 'Brand refresh', quantity: 1, unit_price: 7500 }] }) });
assert.equal(put.status, 200);
ok('human edits price in the app');
assert.equal((await fetch(`${BASE}/api/proposals/${created.id}/publish`, { method: 'POST', headers: { cookie } })).status, 200);
ok('published');

const pub = await (await fetch(created.share_url)).text();
assert.ok(pub.includes('$7,500.00') && pub.includes('<strong>Acme Coffee</strong>'));
ok('client page live with edited price');

const slug = created.share_url.split('/p/')[1];
const sign = await fetch(`${BASE}/p/${slug}/respond`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ decision: 'accept', name: 'Sam Lee', agree: 'on', comment: 'Go!' }) });
assert.equal(sign.status, 302);
const got = await call('get_proposal', { id: created.id });
assert.equal(got.status, 'accepted');
assert.equal(got.signed_by, 'Sam Lee');
assert.ok(got.views >= 1);
ok('client signed; Claude can read it back via get_proposal');

const lockedTry = await client.callTool({ name: 'update_proposal', arguments: { id: created.id, title: 'x' } });
assert.ok(lockedTry.isError);
ok('signed proposal is locked');

assert.equal((await fetch(`${BASE}/mcp/bad_key`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).status, 401);
ok('unknown connector key rejected');

await client.close();
console.log('\nAll checks passed.');
