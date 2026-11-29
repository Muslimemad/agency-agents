import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT, loadConfig } from '../src/config.mjs';
import { parseCsv, toCsv } from '../src/leads/csv.mjs';
import { importListKit, mapHeaders, detectTrade } from '../src/leads/listkit.mjs';
import { dedupe } from '../src/leads/dedupe.mjs';
import { auditHtml } from '../src/audit/site-audit.mjs';
import { scoreLead, tierFor } from '../src/leads/score.mjs';
import { renderSite, contrast } from '../src/sites/render.mjs';
import { renderSequence, lintEmail, exportCampaign, variablesFor, planSends } from '../src/outreach/sequence.mjs';
import { ruleClassify, classifyReply } from '../src/outreach/router.mjs';
import { validateIntake } from '../src/fulfill/onboard.mjs';
import { gate } from '../src/fulfill/qa.mjs';
import { createService, twilioSignature } from '../src/fulfill/speed-to-lead.mjs';
import { summarize } from '../src/report/monthly.mjs';

const cfg = loadConfig();
const realCfg = structuredClone(cfg);
Object.assign(realCfg.agency, {
  senderFirstName: 'Alex', postalAddress: '100 Main St, Mesa, AZ 85201', bookingUrl: 'https://cal.com/sitesprint/15min',
  claimBaseUrl: 'https://sitesprint.co/claim', website: 'https://sitesprint.co', previewBaseUrl: 'https://preview.sitesprint.co',
});
const sample = readFileSync(path.join(ROOT, 'fixtures/listkit-sample.csv'), 'utf8');

test('csv round-trips quotes, commas and newlines', () => {
  const rows = [{ a: 'x, y', b: 'he said "hi"', c: 'line1\nline2' }];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});

test('ListKit import maps aliased headers and rejects bad rows', () => {
  const { leads, rejected, mapping } = importListKit(sample);
  assert.equal(mapping.company, 'Company Name');
  assert.equal(mapping.phone, 'Company Phone');
  assert.equal(leads.length, 6);
  assert.deepEqual(rejected.map((r) => r.reason).sort(), ['bad email', 'not a target trade']);
  const df = leads.find((l) => l.company === 'Desert Flow Plumbing');
  assert.equal(df.website, 'https://desertflowplumbing.example');
  assert.equal(df.phone, '(480) 555-0141');
  assert.equal(df.trade, 'plumbing');
});

test('ListKit import fails loudly when required columns are missing', () => {
  assert.throws(() => importListKit('Name,Phone\nBob,123\n'), /no column for "email"/);
});

test('header aliases are case/punctuation-insensitive', () => {
  const { mapping } = mapHeaders(['EMAIL ADDRESS', 'Organization Name', 'Company_Domain']);
  assert.equal(mapping.email, 'EMAIL ADDRESS');
  assert.equal(mapping.company, 'Organization Name');
});

test('trade detection', () => {
  assert.equal(detectTrade('Heating & Air Conditioning'), 'hvac');
  assert.equal(detectTrade('Landscaping'), null);
});

test('dedupe keeps one contact per company and honors suppression', () => {
  const { leads } = importListKit(sample);
  const { kept, dropped } = dedupe(leads, { suppression: new Set(['@voltworkselectric.example']) });
  assert.ok(dropped.some((d) => d.reason === 'company already in CRM'));
  assert.ok(dropped.some((d) => d.reason === 'suppressed'));
  assert.equal(kept.filter((l) => l.company.startsWith('Desert Flow')).length, 1);
});

test('audit flags the problems that cost calls', () => {
  const bad = auditHtml(readFileSync(path.join(ROOT, 'fixtures/old-sites/desertflowplumbing.example.html'), 'utf8'), { url: 'http://desertflowplumbing.example', now: new Date('2026-11-29') });
  assert.equal(bad.checks.mobileViewport, false);
  assert.equal(bad.checks.tapToCall, false);
  assert.equal(bad.copyrightYear, 2017);
  assert.ok(bad.issues.some((i) => /tap-to-call/.test(i)));
  const good = auditHtml(readFileSync(path.join(ROOT, 'fixtures/old-sites/brightlineroofing.example.html'), 'utf8'), { url: 'https://brightlineroofing.example', now: new Date('2026-11-29') });
  assert.ok(good.score >= 85, `good site scored ${good.score}`);
});

test('scoring: no website is A tier, franchise and strong sites drop out', () => {
  const owner = { company: 'Cool Breeze', title: 'Owner', employees: 6, rating: null };
  assert.equal(tierFor(scoreLead(owner, { reachable: false }).score, cfg), 'A');
  assert.equal(tierFor(scoreLead({ ...owner, company: 'Mr. Rooter of Tempe' }, { reachable: false }).score, cfg), 'C');
  assert.equal(tierFor(scoreLead(owner, { reachable: true, score: 95, checks: {} }).score, cfg), 'C');
});

test('preview site is noindex, labelled, and has tap-to-call', () => {
  const files = renderSite({ kind: 'plumbing', mode: 'preview', company: 'Desert Flow Plumbing', phone: '(480) 555-0141', city: 'Mesa', state: 'AZ', previewExpires: '2026-12-13' });
  const html = files['index.html'];
  assert.match(html, /name="robots" content="noindex,nofollow"/);
  assert.match(html, /Preview built for Desert Flow Plumbing\. Not live\./);
  assert.match(html, /href="tel:\+14805550141"/);
  assert.equal(files['robots.txt'], 'User-agent: *\nDisallow: /\n');
  assert.doesNotMatch(html, /id="faq"/, 'previews must not invent FAQ answers for the contractor');
});

test('production site builds service-area pages, schema and sitemap', () => {
  const files = renderSite({ kind: 'hvac', mode: 'production', company: 'Cool Breeze', phone: '(602) 555-0177', city: 'Phoenix', state: 'AZ', serviceAreas: ['Phoenix', 'Glendale'], license: 'ROC 123456', domain: 'coolbreeze.co' });
  assert.ok(files['areas/glendale.html']);
  assert.match(files['index.html'], /HomeAndConstructionBusiness/);
  assert.match(files['sitemap.xml'], /coolbreeze\.co\/areas\/phoenix\.html/);
  assert.doesNotMatch(files['index.html'], /noindex/);
});

test('trade palettes meet 4.5:1 contrast for button text', async () => {
  const { TRADES, AGENCY } = await import('../src/sites/templates.mjs');
  for (const p of [...Object.values(TRADES), AGENCY]) {
    for (const c of [p.palette.primary, p.palette.accent]) assert.ok(Math.max(contrast(c, '#FFFFFF'), contrast(c, '#111111')) >= 4.5, c);
  }
});

const lead = { email: 'dana@desertflowplumbing.example', firstName: 'Dana', company: 'Desert Flow Plumbing', city: 'Mesa', trade: 'plumbing' };

test('A-tier sequence passes lint once the agency details are real', () => {
  const emails = renderSequence(lead, { topIssue: 'has no tap-to-call button', previewUrl: 'https://preview.sitesprint.co/desert-flow', expires: '2026-12-13', slug: 'desert-flow' }, realCfg);
  assert.equal(emails.length, 4);
  for (const e of emails) assert.deepEqual(e.problems, [], `step ${e.step}: ${e.problems}`);
  assert.match(emails[2].subject, /one water heater/);
});

test('sequence is blocked while config has placeholders', () => {
  const emails = renderSequence(lead, { topIssue: 'x', previewUrl: 'https://preview.example/x', expires: '2026-12-13', slug: 'x' }, cfg);
  const all = emails.flatMap((e) => e.problems).join(' | ');
  assert.match(all, /unfilled merge tags/);
  assert.match(all, /placeholder URL/);
});

test('B-tier (no preview) never claims a site was built', () => {
  const emails = renderSequence(lead, { topIssue: 'has no tap-to-call button', previewUrl: '', expires: '', slug: '' }, realCfg);
  assert.equal(emails.length, 2);
  for (const e of emails) {
    assert.deepEqual(e.problems, []);
    assert.doesNotMatch(e.body, /built you|already done/i);
  }
});

test('lint catches missing opt-out and banned claims', () => {
  const p = lintEmail({ subject: 'We guarantee #1 on Google', body: 'Hi' }, 1);
  assert.ok(p.includes('missing opt-out line'));
  assert.ok(p.some((x) => /banned claim/.test(x)));
});

test('campaign export splits spec-site and audit campaigns', () => {
  const mk = (preview) => {
    const ctx = { topIssue: 'x', previewUrl: preview, expires: '2026-12-13', slug: 's' };
    return { vars: variablesFor(lead, ctx, realCfg), emails: renderSequence(lead, ctx, realCfg) };
  };
  const out = exportCampaign([mk('https://preview.sitesprint.co/s'), mk('')]);
  assert.equal(out['spec-site'].count, 1);
  assert.equal(out.audit.count, 1);
  assert.match(out['spec-site'].rendered.split('\n')[0], /step4_body/);
  assert.doesNotMatch(out.audit.rendered.split('\n')[0], /step3_/);
});

test('send plan respects the ListKit bundle inbox cap', () => {
  const plan = planSends(2500, cfg);
  assert.equal(plan.capacity, 1000);
  assert.equal(plan.today, 1000);
  assert.equal(plan.deferred, 1500);
  assert.equal(plan.perInbox, 25);
});

test('reply rules: opt-outs, OOO and legal threats never reach the model', () => {
  assert.equal(ruleClassify('no').class, 'unsubscribe');
  assert.equal(ruleClassify('Please remove me from your list').class, 'unsubscribe');
  assert.equal(ruleClassify('I am out of the office until Monday').class, 'out_of_office');
  assert.equal(ruleClassify('My attorney will be in touch').class, 'needs_human');
  assert.equal(ruleClassify('later').class, 'not_now');
  assert.equal(ruleClassify('How much is it per month?'), null);
});

const fakeClient = (payload, stop = 'end_turn') => ({ beta: { messages: { create: async (req) => { fakeClient.last = req; return { stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(payload) }] }; } } } });

test('router: model result above threshold is used, with structured output + fallbacks', async () => {
  const r = await classifyReply('How much is it per month?', { client: fakeClient({ class: 'question', confidence: 0.93, objection_type: 'none', reply_draft: 'It is $497/mo.' }) });
  assert.equal(r.class, 'question');
  assert.equal(fakeClient.last.output_config.format.type, 'json_schema');
  assert.equal(fakeClient.last.fallbacks, 'default');
});

test('router: low confidence, refusal, garbage or no API key go to a human', async () => {
  assert.equal((await classifyReply('hmm', { client: fakeClient({ class: 'interested', confidence: 0.5, objection_type: 'none', reply_draft: 'x' }) })).class, 'needs_human');
  assert.equal((await classifyReply('hmm', { client: fakeClient({}, 'refusal') })).class, 'needs_human');
  assert.equal((await classifyReply('hmm', { client: { beta: { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }) } } } })).class, 'needs_human');
  assert.equal((await classifyReply('hmm', {})).class, 'needs_human');
});

test('intake validation catches TODOs, 555 numbers and .example domains', () => {
  const v = validateIntake(JSON.parse(readFileSync(path.join(ROOT, 'clients/site-sprint/intake.json'), 'utf8')));
  assert.equal(v.ok, false);
  assert.ok(v.placeholders.includes('postalAddress'));
  assert.ok(v.placeholders.some((p) => p.startsWith('phone (fictional')));
  assert.ok(v.placeholders.some((p) => p.startsWith('domain (placeholder')));
});

test('Reality Checker defaults to NEEDS WORK on any failure or missing evidence', () => {
  assert.equal(gate([{ name: 'a', pass: true }]).verdict, 'GO');
  assert.equal(gate([{ name: 'a', pass: true }, { name: 'b', pass: null }]).verdict, 'NEEDS WORK');
  assert.equal(gate([{ name: 'a', pass: false }]).verdict, 'NEEDS WORK');
});

const client = { clientId: 'cb', company: 'Cool Breeze', phone: '(602) 555-0177', ownerPhone: '(602) 555-0199', siteBase: 'https://coolbreeze.co' };

test('speed-to-lead: form lead alerts the owner and confirms to a consenting customer', async () => {
  const eventsFile = path.join(mkdtempSync(path.join(tmpdir(), 'stl-')), 'events.jsonl');
  const svc = createService({ clients: { cb: client }, env: {}, eventsFile });
  const r = await svc.handle('POST', '/lead', { client: 'cb', name: 'Pat Doe', phone: '602-555-1234', topic: 'No cooling', sms_consent: 'yes' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, 'https://coolbreeze.co/thanks.html');
  assert.equal(svc.sent.length, 2);
  assert.equal(svc.sent[0].to, '+16025550199');
  assert.match(svc.sent[0].body, /Pat Doe/);
  const noConsent = await svc.handle('POST', '/lead', { client: 'cb', name: 'Lee', phone: '602-555-9999' });
  assert.equal(noConsent.status, 303);
  assert.equal(svc.sent.length, 3, 'no customer text without consent');
  assert.equal((await svc.handle('POST', '/lead', { client: 'cb', name: 'X', phone: '12' })).status, 422);
});

test('speed-to-lead: missed calls get a text-back, answered calls do not', async () => {
  const eventsFile = path.join(mkdtempSync(path.join(tmpdir(), 'stl-')), 'events.jsonl');
  const svc = createService({ clients: { cb: client }, env: {}, eventsFile });
  const voice = await svc.handle('POST', '/twilio/voice', { To: '+16025550177', From: '+16025551111', CallSid: 'CA1' });
  assert.match(voice.body, /<Dial timeout="20" action="\/twilio\/dial-status"[^>]*>\+16025550199<\/Dial>/);
  await svc.handle('POST', '/twilio/dial-status', { To: '+16025550177', From: '+16025551111', CallSid: 'CA1', DialCallStatus: 'completed' });
  assert.equal(svc.sent.length, 0);
  await svc.handle('POST', '/twilio/dial-status', { To: '+16025550177', From: '+16025552222', CallSid: 'CA2', DialCallStatus: 'no-answer' });
  assert.equal(svc.sent.length, 2);
  assert.equal(svc.sent[0].to, '+16025552222');
  assert.match(svc.sent[0].body, /Sorry we missed you/);
  const events = readFileSync(eventsFile, 'utf8').trim().split('\n').map(JSON.parse);
  const s = summarize(events, { clientId: 'cb', month: events[0].at.slice(0, 7) });
  assert.equal(s.calls, 1);
  assert.equal(s.missedSaved, 1);
});

test('speed-to-lead: live mode rejects unsigned Twilio webhooks', async () => {
  const env = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'secret', PUBLIC_BASE_URL: 'https://stl.sitesprint.co' };
  const svc = createService({ clients: { cb: client }, env, eventsFile: path.join(mkdtempSync(path.join(tmpdir(), 'stl-')), 'e.jsonl') });
  const params = { To: '+16025550177', From: '+16025551111', CallSid: 'CA9' };
  assert.equal((await svc.handle('POST', '/twilio/voice', params, {})).status, 403);
  const sig = twilioSignature('secret', 'https://stl.sitesprint.co/twilio/voice', params);
  assert.equal((await svc.handle('POST', '/twilio/voice', params, { 'x-twilio-signature': sig })).status, 200);
});

test('fixtures exist for the offline demo', () => {
  assert.ok(existsSync(path.join(ROOT, 'fixtures/old-sites/voltworkselectric.example.html')));
});
