# Pitchlink

**Your Claude writes the proposal. Pitchlink gets it signed.**

Freelancers, agencies and consultants tell their own Claude about a deal in plain words. Claude writes a full client proposal (intro, scope, timeline, terms, priced line items) and sends it into Pitchlink over MCP. The owner reviews and edits it in Pitchlink, publishes one link, and the client opens it, accepts with a typed signature or declines with a note. Pitchlink tracks every view and response, and Claude can read that back ("which proposals were viewed but not signed?").

**No AI inside.** Pitchlink has no OpenAI, Anthropic or other AI keys. Claude does the writing on the customer's own Claude plan; Pitchlink does storage, editing, hosting, tracking and signatures.

| | |
|---|---|
| Live app | `https://pitchlink-seven.vercel.app` |
| Test login | `demo@pitchlink.app` / `demo1234` |
| MCP link (demo account) | `https://pitchlink-seven.vercel.app/mcp/pk_demo_volopay_review` |

## Connect it to Claude

**Claude.ai / Claude desktop**
1. Settings → Connectors → **Add custom connector**.
2. Name: `Pitchlink`. URL: the MCP link above (or your own, from *Connect Claude* in the app after you sign up).
3. In a new chat, enable Pitchlink in the tools menu and ask:
   > Write a proposal in Pitchlink for Acme Coffee: brand refresh with logo, colours and packaging, 6 weeks, around $8,000. Add an optional social media kit for $1,200.
4. Open the app: the draft is on the dashboard (it appears live, no refresh). Edit anything, press **Publish**, open the client link and sign it.

**Claude Code**
```bash
claude mcp add --transport http pitchlink https://pitchlink-seven.vercel.app/mcp/pk_demo_volopay_review
```

### MCP tools
| Tool | What it does |
|---|---|
| `create_proposal` | Creates a draft proposal with sections and priced line items |
| `list_proposals` | Lists proposals with status, totals, views, signatures |
| `get_proposal` | Full proposal plus activity log |
| `update_proposal` | Changes fields; signed proposals are locked |

## How it works

```
You ──"write a proposal for…"──▶ your Claude ──MCP (create_proposal)──▶ Pitchlink (draft)
                                                                          │ you edit + Publish
                                                       client ◀── share link /p/<slug>
                                                          └── Accept & sign / Decline ──▶ status, views, signature
```

- Node + Express, server-rendered pages, no front-end build.
- MCP: official `@modelcontextprotocol/sdk`, stateless Streamable HTTP at `POST /mcp/<api_key>`. The key in the URL picks the account, so each user gets a private connector link.
- Postgres in production (`DATABASE_URL`); embedded Postgres (PGlite) locally, same SQL.
- Status flow: `draft → published → viewed → signed | declined`. Drafts are not public. Signed proposals are locked.

## Run locally

```bash
npm install
npm start            # http://localhost:3000, demo account is created on first start
npm test             # end-to-end check against the running server (BASE=http://localhost:3000)
```

## Deploy

**Vercel (live version, free)**: import the repo in Vercel; `vercel.json` points it at `src/app.js` (Express). Add a Neon Postgres database from the project's *Storage* tab, which sets `DATABASE_URL`, then redeploy. Every push to `main` deploys.

**Render (alternative)**: **New → Blueprint**, pick the repo. `render.yaml` creates the web service and a free Postgres database. The free service sleeps when idle, so the first request can take ~50 s.

Check `https://<host>/health` → `{"ok":true}`.

Optional env vars: `DEMO_PASSWORD`, `DEMO_API_KEY`, `PUBLIC_URL` (force the base URL used in links).
