# Site Sprint Engine

The working engine behind the [Booked-Jobs Website System](../workflow-home-services-contractor-funnel.md) playbook and the [home-services runbook](../../strategy/runbooks/scenario-home-services-websites.md). It runs the whole loop for US roofing, HVAC, plumbing and electrical contractors:

```
ListKit export ─▶ import + dedupe ─▶ website audit + ICP score ─▶ spec (preview) sites
      ─▶ 4-step email (A tier) / 2-step audit email (B tier) ─▶ ListKit Email Engine
      ─▶ reply router (rules + Claude) ─▶ claim / call ─▶ onboarding ─▶ production site
      ─▶ QA + Reality Checker gate ─▶ speed-to-lead + missed-call text-back ─▶ monthly report
```

Node 22+, one dependency (`@anthropic-ai/sdk`, only used by the reply router). Playwright is optional and enables the browser QA checks and screenshots.

```bash
npm install
npm test
```

## Commands

| Command | Agent that owns it | What it does |
|---|---|---|
| `node src/cli.mjs import <listkit.csv> [--dry-run]` | Outbound Strategist | Maps ListKit columns by alias, rejects unverified emails and non-target trades, dedupes one contact per company, applies suppression |
| `node src/cli.mjs score [--offline <dir>]` | Outbound Strategist | Audits each lead's website (live fetch, or HTML fixtures offline), scores 0-100, tiers A/B/C |
| `node src/cli.mjs previews --out <dir>` | Frontend Developer | Builds a `noindex` preview site for every A-tier lead, labelled and set to expire in 14 days |
| `node src/cli.mjs sequence --out <dir>` | Sales Outreach + Legal Compliance Checker | Renders emails, lints them, writes one ListKit campaign per tier, plans sends against the bundle's inbox cap |
| `node src/cli.mjs reply --email <e> --text "<reply>"` | Sales Outreach | Routes a reply: opt-outs/OOO/legal by rule, the rest by Claude with structured output; low confidence goes to a human |
| `node src/cli.mjs suppress <email or @domain>` | Legal Compliance Checker | Global opt-out |
| `node src/cli.mjs pipeline --leads <csv> --out <dir> [--offline <dir>]` | Agents Orchestrator | All acquisition steps in order |
| `node src/cli.mjs fulfill --client <dir> --out <dir>` | Orchestrator → Evidence Collector → Reality Checker | Validates intake, builds the production site, runs QA, gives GO / NEEDS WORK (exit code 2 on NEEDS WORK) |
| `node src/cli.mjs simulate --client <dir> --month YYYY-MM` | Evidence Collector | Pushes test calls and form fills through the real speed-to-lead handlers in dry run |
| `node src/cli.mjs report --client <dir> --month YYYY-MM --events <file>` | Analytics Reporter | One-page Booked-Jobs Report |
| `node src/cli.mjs status` | Agents Orchestrator | Funnel counts and any config placeholders still blocking outreach |
| `npm run serve:speed-to-lead` | — | Webhook service for site forms and Twilio calls (dry run until `TWILIO_*` is set) |

Try the acquisition side on the sample data (fictional businesses on `.example` domains):

```bash
node src/cli.mjs pipeline --leads fixtures/listkit-sample.csv --offline fixtures/old-sites --out out/demo
```

## ListKit: lead source and sending engine

The ListKit Bundle covers two jobs here: lead data (owner contacts at contractor companies) and sending (pre-built domains and inboxes plus the Email Engine). Per ListKit's own docs, the bundle is $597/month and includes 20 domains, 40 Google Workspace inboxes and 10,000 lead credits a month. Check the current terms before you buy.

- **In:** export leads from ListKit (Order History → Download CSV) and run `import`. The importer matches columns by common aliases because ListKit's exact export headers couldn't be checked from here. Run `import --dry-run` on your first real export: it prints every mapping and every ignored column, and fails if email or company is missing. Add any missing alias to `ALIASES` in `src/leads/listkit.mjs`.
- **Out:** `sequence` writes `listkit-spec-site-campaign.csv` (contacts + custom variables, for the templates in `src/outreach/sequence.mjs`) and `listkit-spec-site-rendered.csv` (every step fully written per lead), plus the same pair for the `audit` campaign. Upload whichever shape your Email Engine campaign takes. The templates use `{{snake_case}}` merge tags; confirm ListKit's tag syntax and rename if it differs.
- **Volume:** `engine.config.json` → `outreach.inboxes` × `sendsPerInboxPerDay` (40 × 25 = 1,000/day by default). `sequence` never plans more than that per day. Keep 25/inbox/day or lower to protect the domains.
- **Replies:** route each reply through `reply` (or call `classifyReply` from a ListKit webhook / Zapier hook). Unsubscribes are suppressed across the CRM immediately; mirror them into ListKit too.
- **Lead data gap:** ListKit records usually have no Google rating or review count, so scoring treats an unknown rating as neutral and leans on the website audit. If you add a Maps enrichment step later, put `Rating` and `Reviews` columns in the CSV and the scorer uses them.

## Before anything is sent

The engine refuses to clear outreach while `engine.config.json` still has `TODO` values, and the compliance lint fails any email with an unfilled merge tag, a `.example` URL, a missing postal address on the first touch or a missing opt-out line. You need:

1. Site Sprint's legal name, postal address, sender name, reply-to, booking link, claim URL, website and preview domain in `engine.config.json`.
2. ListKit Bundle inboxes and domains warmed up before full volume. Ask ListKit what warm-up its bundle includes, and ramp new domains gradually either way.
3. A Twilio number per client (and one for Site Sprint), each registered for A2P 10DLC before texting.
4. `ANTHROPIC_API_KEY` for the reply router. Without it, every reply that isn't caught by a rule goes to a human.
5. A US attorney's read of the guarantee wording and the outreach practice. The lint is a checklist, not legal advice.

## Site Sprint as the first client

`clients/site-sprint/` is the dogfood test: Site Sprint gets fulfilled by the same engine it sells.

- `intake.json`: onboarding form. Phone numbers are fictional (555-01xx) and domains are `.example` on purpose, so the site renders but cannot ship.
- `site/`: the production site the engine built.
- `qa/qa-report.md`: 19 of 20 checks pass. The one failure is "real business data", so the Reality Checker says **NEEDS WORK** until the intake is filled in.
- `qa/mobile.png`, `qa/desktop.png`: screenshots from the QA run.
- `qa/report-2026-11.html`: a Booked-Jobs Report built from **simulated** traffic (30 calls, 10 form fills), labelled as a test report.

To finish it: replace every placeholder in `clients/site-sprint/intake.json`, then re-run `node src/cli.mjs fulfill --client clients/site-sprint --out out/site-sprint` until it says GO.

## Production notes

- `src/store.mjs` is a JSON-file CRM for one operator. Move to Postgres/Supabase (the playbook's `leads` table) before running multiple workers.
- Schedule with n8n, cron or a hosted agent: `import` + `score` + `previews` + `sequence` daily; `report` on the 1st.
- Host previews and client sites on any static host (Vercel, Netlify, S3). Previews must stay `noindex` and be deleted on request or at expiry.
- The speed-to-lead service validates Twilio signatures in live mode (`PUBLIC_BASE_URL` must match the URL Twilio calls). Put client records in `data/clients.json` keyed by `clientId`.
