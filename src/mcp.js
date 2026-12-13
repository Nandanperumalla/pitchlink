// MCP endpoint. Claude connects to https://<host>/mcp/<api_key> and gets these tools.
// No AI runs here: Claude writes the content, Pitchlink stores, hosts and tracks it.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import * as db from './db.js';

const section = z.object({
  heading: z.string().describe('Section heading, e.g. "Scope of work", "Timeline", "Why us"'),
  body: z.string().describe('Section text. Markdown: **bold**, *italic*, "- " bullets, blank line between paragraphs.'),
});
const item = z.object({
  description: z.string().describe('What the client pays for'),
  quantity: z.number().min(0).default(1),
  unit_price: z.number().min(0).describe('Price per unit in the proposal currency'),
  optional: z.boolean().default(false).describe('true for an optional add-on that is not in the total'),
});

function summary(p, base) {
  const t = db.totals(p);
  return {
    id: p.id,
    title: p.title,
    client: p.client_name,
    status: p.status,
    total: `${p.currency} ${t.total.toFixed(2)}`,
    optional_add_ons: t.optional ? `${p.currency} ${t.optional.toFixed(2)}` : undefined,
    views: p.view_count,
    last_viewed_at: p.last_viewed_at,
    signed_by: p.signed_name || undefined,
    responded_at: p.responded_at || undefined,
    client_comment: p.client_comment || undefined,
    edit_url: `${base}/app/p/${p.id}`,
    share_url: `${base}/p/${p.slug}`,
  };
}
const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });

export function buildServer(user, base) {
  const server = new McpServer(
    { name: 'pitchlink', version: '1.0.0' },
    {
      instructions:
        `Pitchlink hosts client proposals for ${user.name}${user.company ? ` (${user.company})` : ''}. ` +
        'You write the proposal; Pitchlink saves it as a draft the user reviews and edits, then publishes a link the client opens and signs. ' +
        'Always give the user the edit_url after creating or changing a proposal. Prices are numbers in the proposal currency.',
    },
  );

  server.registerTool(
    'create_proposal',
    {
      title: 'Create proposal',
      description:
        'Create a client proposal (quote) in Pitchlink as a DRAFT. Write a persuasive, specific proposal: a short intro to the client, ' +
        '3-6 sections (e.g. understanding of the need, scope, deliverables, timeline, terms), and priced line items. ' +
        'The user reviews and edits it in Pitchlink before publishing. Returns the edit link and the future client link.',
      inputSchema: {
        title: z.string().describe('Proposal title, e.g. "Brand refresh for Acme Coffee"'),
        client_name: z.string().describe('Client company or person'),
        client_email: z.string().optional().describe('Client email if known'),
        intro: z.string().describe('Opening note addressed to the client (markdown)'),
        sections: z.array(section).describe('Body sections in order'),
        line_items: z.array(item).describe('Priced items'),
        currency: z.string().length(3).default('USD').describe('ISO currency code, e.g. USD, SGD, INR, EUR'),
        valid_until: z.string().optional().describe('Expiry date YYYY-MM-DD'),
      },
    },
    async (args) => {
      const p = await db.createProposal(user.id, args, 'mcp');
      return text({ message: 'Draft proposal created. Ask the user to review it at edit_url and press Publish to make share_url live.', ...summary(p, base) });
    },
  );

  server.registerTool(
    'list_proposals',
    {
      title: 'List proposals',
      description: 'List the user\'s proposals with status (draft, sent, viewed, accepted, declined), totals and client activity.',
      inputSchema: { status: z.enum(['draft', 'sent', 'viewed', 'accepted', 'declined']).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ status }) => {
      const rows = await db.listProposals(user.id, status);
      if (!rows.length) return text('No proposals yet.');
      return text(rows.map((p) => summary(p, base)));
    },
  );

  server.registerTool(
    'get_proposal',
    {
      title: 'Get proposal',
      description: 'Get one proposal in full: content, line items, status, views, signature, client comment and activity log.',
      inputSchema: { id: z.string().describe('Proposal id, e.g. prp_...') },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const p = await db.getProposal(user.id, id);
      if (!p) return fail(`No proposal with id ${id}.`);
      const events = await db.eventsFor(id);
      return text({
        ...summary(p, base),
        client_email: p.client_email,
        intro: p.intro,
        sections: p.sections,
        line_items: p.line_items,
        currency: p.currency,
        valid_until: p.valid_until,
        activity: events.map((e) => ({ at: e.created_at, what: e.detail })),
      });
    },
  );

  server.registerTool(
    'update_proposal',
    {
      title: 'Update proposal',
      description:
        'Change an existing proposal. Only pass the fields to change. sections and line_items replace the whole list, so send the full list. ' +
        'Signed (accepted) proposals are locked.',
      inputSchema: {
        id: z.string(),
        title: z.string().optional(),
        client_name: z.string().optional(),
        client_email: z.string().optional(),
        intro: z.string().optional(),
        sections: z.array(section).optional(),
        line_items: z.array(item).optional(),
        currency: z.string().length(3).optional(),
        valid_until: z.string().optional(),
      },
    },
    async ({ id, ...patch }) => {
      try {
        const p = await db.updateProposal(user.id, id, patch, 'mcp');
        if (!p) return fail(`No proposal with id ${id}.`);
        return text({ message: 'Proposal updated.', ...summary(p, base) });
      } catch (e) {
        return fail(e.message);
      }
    },
  );

  return server;
}

export function mountMcp(app, baseUrl) {
  // Stateless Streamable HTTP: a fresh server per request, the API key in the path picks the account.
  app.post('/mcp/:key', async (req, res) => {
    const user = await db.userByKey(req.params.key);
    if (!user) {
      return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unknown Pitchlink connector link. Copy it again from your Pitchlink dashboard.' }, id: null });
    }
    const server = buildServer(user, baseUrl(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('MCP error', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  });
  const notAllowed = (_req, res) =>
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.get('/mcp/:key', notAllowed);
  app.delete('/mcp/:key', notAllowed);
}
