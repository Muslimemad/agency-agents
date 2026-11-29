#!/usr/bin/env node
// Site Sprint engine CLI. The Agents Orchestrator runs these on a schedule;
// each command is idempotent per lead stage, so re-running resumes.
//
//   sprint import <listkit.csv> [--dry-run]       ListKit export -> CRM (dedupe + suppression)
//   sprint score [--offline <dir>]                audit websites + ICP score + tier
//   sprint previews --out <dir>                   spec sites for A-tier leads
//   sprint sequence --out <dir>                   4-step emails, lint, ListKit Email Engine export
//   sprint reply --email <e> --text "<reply>"     route a reply (Claude + rules)
//   sprint suppress <email|@domain>               global opt-out
//   sprint pipeline --leads <csv> --out <dir> [--offline <dir>]   all of the above
//   sprint fulfill --client <dir> --out <dir>     onboard + build + QA gate for one client
//   sprint report --client <dir> --month YYYY-MM [--events <file>] [--out <file>]
//   sprint simulate --client <dir> --month YYYY-MM [--events <file>]   dry-run traffic test
//   sprint status                                  funnel counts

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig, findPlaceholders, dailyCapacity } from './config.mjs';
import { Store } from './store.mjs';
import { importListKit } from './leads/listkit.mjs';
import { dedupe } from './leads/dedupe.mjs';
import { auditHtml, auditUrl } from './audit/site-audit.mjs';
import { scoreLead, tierFor } from './leads/score.mjs';
import { buildSpecSite } from './sites/spec-site.mjs';
import { renderSequence, variablesFor, exportCampaign, planSends } from './outreach/sequence.mjs';
import { classifyReply, makeClient } from './outreach/router.mjs';
import { onboard } from './fulfill/onboard.mjs';
import { staticChecks, browserChecks, gate } from './fulfill/qa.mjs';
import { readEvents, summarize, renderReport } from './report/monthly.mjs';
import { simulate } from './fulfill/simulate.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name, def) => { const i = args.indexOf(`--${name}`); return i === -1 ? def : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const cfg = loadConfig();
const store = new Store(flag('db', path.join(ROOT, 'data/crm.json')));
const say = (...m) => console.log(...m);

function cmdImport(file, dryRun = false) {
  const { leads, mapping, unmapped, rejected } = importListKit(readFileSync(file, 'utf8'));
  const { kept, dropped } = dedupe(leads, { existing: store.leads, suppression: store.suppression });
  say(`ListKit import: ${leads.length + rejected.length} rows → ${kept.length} new, ${dropped.length} deduped/suppressed, ${rejected.length} rejected`);
  say(`  mapped: ${Object.entries(mapping).map(([k, v]) => `${k}←"${v}"`).join(', ')}`);
  if (unmapped.length) say(`  ignored columns: ${unmapped.join(', ')}`);
  for (const r of [...rejected, ...dropped]) say(`  - ${r.company || r.email}: ${r.reason}`);
  if (dryRun) return say('  (dry run: nothing saved)');
  for (const l of kept) store.add(l);
  store.save();
}

async function cmdScore(offlineDir) {
  const todo = store.byStage('sourced');
  for (const lead of todo) {
    let audit;
    if (offlineDir) {
      const host = lead.website ? new URL(lead.website).hostname : '';
      const f = host && path.join(offlineDir, `${host}.html`);
      audit = f && existsSync(f) ? { ...auditHtml(readFileSync(f, 'utf8'), { url: lead.website }), reachable: true } : { reachable: false, issues: [lead.website ? "didn't load when we tried it" : 'has no website'], score: 0, checks: {} };
    } else audit = await auditUrl(lead.website);
    const { score, parts } = scoreLead(lead, audit);
    Object.assign(lead, { audit, score, scoreParts: parts, tier: tierFor(score, cfg) });
    store.move(lead, lead.tier === 'C' ? 'dropped' : 'scored', `score ${score} tier ${lead.tier}`);
    say(`  ${lead.tier} ${String(score).padStart(3)}  ${lead.company} (${lead.trade}, ${lead.city || '?'}): ${parts.map((p) => `${p.pts > 0 ? '+' : ''}${p.pts} ${p.why}`).join('; ')}`);
  }
  store.save();
  say(`scored ${todo.length}`);
}

function cmdPreviews(outDir) {
  let built = 0;
  for (const lead of store.byStage('scored').filter((l) => l.tier === 'A')) {
    try {
      const r = buildSpecSite(lead, cfg, path.join(outDir, 'previews'));
      Object.assign(lead, { previewUrl: r.previewUrl, previewSlug: r.slug, previewExpires: r.expires, previewDir: path.relative(ROOT, r.dir) });
      store.move(lead, 'spec_built', r.previewUrl);
      built++;
    } catch (err) { say(`  ! ${lead.company}: ${err.message}`); lead.buildError = err.message; }
  }
  store.save();
  say(`spec sites built: ${built} → ${path.join(outDir, 'previews')}`);
}

function cmdSequence(outDir) {
  const ready = store.leads.filter((l) => l.stage === 'spec_built' || (l.stage === 'scored' && l.tier === 'B'));
  if (!ready.length) return say('no leads ready for sequence');
  const rows = [];
  const problems = [];
  for (const lead of ready) {
    const topIssue = lead.audit.reachable === false ? (lead.website ? "didn't load when I tried it" : "doesn't exist yet, so Google shows your competitors instead") : (lead.audit.issues[0] || 'is hard to use on a phone');
    const ctx = { topIssue, previewUrl: lead.previewUrl || '', expires: lead.previewExpires || '', slug: lead.previewSlug || '' };
    const emails = renderSequence(lead, ctx, cfg);
    rows.push({ vars: variablesFor(lead, ctx, cfg), emails, lead });
    for (const e of emails) for (const p of e.problems) problems.push(`${lead.company} step ${e.step}: ${p}`);
  }
  mkdirSync(outDir, { recursive: true });
  const exportsByCampaign = exportCampaign(rows);
  for (const [name, x] of Object.entries(exportsByCampaign)) {
    writeFileSync(path.join(outDir, `listkit-${name}-campaign.csv`), x.campaign);
    writeFileSync(path.join(outDir, `listkit-${name}-rendered.csv`), x.rendered);
    say(`campaign "${name}": ${x.count} leads → listkit-${name}-campaign.csv, listkit-${name}-rendered.csv`);
  }
  writeFileSync(path.join(outDir, 'sample-emails.txt'), rows.map((r) => `===== ${r.lead.company} (tier ${r.lead.tier}) =====\n` + r.emails.map((e) => `--- Day ${e.day} ---\nSubject: ${e.subject}\n\n${e.body}\n`).join('\n')).join('\n'));
  const plan = planSends(rows.length, cfg);
  say(`sequence rendered for ${rows.length} leads → ${outDir}`);
  say(`send plan: ${plan.today} today across ${cfg.outreach.inboxes} inboxes (≤${plan.perInbox}/inbox, capacity ${plan.capacity}/day), ${plan.deferred} deferred`);
  if (problems.length) {
    say(`COMPLIANCE: ${problems.length} problem(s). Campaign export is NOT cleared to send:`);
    for (const p of [...new Set(problems.map((b) => b.replace(/^.*? step \d+: /, '')))]) say(`  - ${p}`);
    return false;
  }
  for (const lead of ready) store.move(lead, 'in_sequence', 'ListKit Email Engine');
  store.save();
  say('compliance lint passed; leads moved to in_sequence');
  return true;
}

async function cmdReply(email, text) {
  const lead = store.leads.find((l) => l.email === email.toLowerCase());
  const result = await classifyReply(text, { client: await makeClient(), model: cfg.router.model, threshold: cfg.router.confidenceThreshold });
  say(JSON.stringify(result, null, 2));
  if (!lead) return say('(no matching lead in CRM; nothing updated)');
  lead.lastReplyClass = result.class;
  if (result.class === 'unsubscribe') store.suppress(lead.email, 'replied unsubscribe');
  else store.move(lead, result.class === 'interested' ? 'hot' : 'replied', result.class);
  store.save();
}

async function cmdFulfill(clientDir, outDir, screenshots = true) {
  const intake = JSON.parse(readFileSync(path.join(clientDir, 'intake.json'), 'utf8'));
  mkdirSync(outDir, { recursive: true });
  say(`Fulfilling "${intake.company}" (${intake.kind}, ${intake.tier})`);
  const { validation, plan, siteDir, files } = onboard(intake, cfg, outDir);
  say(`  built ${files.length} files → ${siteDir}`);
  const results = staticChecks(siteDir, intake, validation);
  if (screenshots) results.push(...await browserChecks(siteDir, path.join(outDir, 'qa')));
  const verdict = gate(results);
  const lines = results.map((r) => `${r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'N/A '}  ${r.name}  (${r.evidence})`);
  const md = `# QA: ${intake.company}\n\nVerdict: **${verdict.verdict}**\n\n| Result | Check | Evidence |\n|---|---|---|\n${results.map((r) => `| ${r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'NOT RUN'} | ${r.name} | ${String(r.evidence).replace(/\|/g, '/')} |`).join('\n')}\n\n## Fulfillment plan\n\n| Step | Owner | Task | Human gate | Status |\n|---|---|---|---|---|\n${plan.map((p) => `| ${p.id} | ${p.owner} | ${p.task.replace(/\|/g, '/')} | ${p.humanGate ? 'yes' : ''} | ${p.status} |`).join('\n')}\n`;
  writeFileSync(path.join(outDir, 'qa-report.md'), md);
  for (const l of lines) say(`  ${l}`);
  say(`Reality Checker: ${verdict.verdict}${verdict.failed.length ? `, failing: ${verdict.failed.join('; ')}` : ''}`);
  say(`  report → ${path.join(outDir, 'qa-report.md')}`);
  return verdict;
}

function cmdReport(clientDir, month, eventsFile, outFile) {
  const intake = JSON.parse(readFileSync(path.join(clientDir, 'intake.json'), 'utf8'));
  const extrasFile = path.join(clientDir, `report-${month}.json`);
  const extras = existsSync(extrasFile) ? JSON.parse(readFileSync(extrasFile, 'utf8')) : {};
  const s = summarize(readEvents(eventsFile), { clientId: intake.clientId, month, baseline: intake.baselineMonthlyCallsAndLeads ?? null, extras });
  const html = renderReport(s, intake, { guaranteeTarget: intake.guaranteeTarget, guaranteeSoFar: s.calls + s.leads, nextMonth: extras.nextMonth || [] });
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  say(`report for ${intake.company} ${month}: ${s.calls} calls, ${s.leads} leads, ${s.missedSaved}/${s.missedCalls} missed calls texted back → ${outFile}`);
}

function cmdStatus() {
  const counts = Object.fromEntries(store.leads.reduce((m, l) => m.set(l.stage, (m.get(l.stage) || 0) + 1), new Map()));
  say(`funnel: ${JSON.stringify(counts)}  suppression: ${store.data.suppression.length}  daily send capacity: ${dailyCapacity(cfg)}`);
  const todo = findPlaceholders(cfg);
  if (todo.length) say(`config still has placeholders (outreach is blocked until filled): ${todo.join(', ')}`);
}

const out = flag('out', path.join(ROOT, 'out'));
switch (cmd) {
  case 'import': cmdImport(args[1], !!flag('dry-run', false)); break;
  case 'score': await cmdScore(flag('offline', null)); break;
  case 'previews': cmdPreviews(out); break;
  case 'sequence': cmdSequence(out); break;
  case 'reply': await cmdReply(flag('email'), flag('text')); break;
  case 'suppress': store.suppress(args[1], 'manual'); store.save(); say(`suppressed ${args[1]}`); break;
  case 'pipeline':
    cmdImport(flag('leads'));
    await cmdScore(flag('offline', null));
    cmdPreviews(out);
    cmdSequence(out);
    cmdStatus();
    break;
  case 'fulfill': { const v = await cmdFulfill(flag('client'), out, !flag('no-screenshots', false)); process.exitCode = v.verdict === 'GO' ? 0 : 2; break; }
  case 'report': cmdReport(flag('client'), flag('month'), flag('events', path.join(ROOT, 'data/events.jsonl')), flag('out', path.join(ROOT, 'out/report.html'))); break;
  case 'simulate': {
    const intake = JSON.parse(readFileSync(path.join(flag('client'), 'intake.json'), 'utf8'));
    const eventsFile = flag('events', path.join(out, 'events.jsonl'));
    const r = await simulate(intake, { eventsFile, month: flag('month') });
    say(`simulated ${r.calls} calls (${r.missed} missed), ${r.forms} form leads → ${eventsFile} ${r.dryRun ? '(DRY RUN: no SMS sent)' : ''}`);
    say(`  would have sent ${r.smsToOwner} owner alerts and ${r.smsToCustomer} customer texts, e.g.:`);
    for (const m of r.sample) say(`  → ${m.to}: ${m.body}`);
    break;
  }
  case 'status': cmdStatus(); break;
  default: say(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 16).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
