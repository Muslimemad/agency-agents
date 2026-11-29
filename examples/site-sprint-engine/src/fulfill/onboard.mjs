// Onboarding (Agents Orchestrator): intake -> validated client record ->
// production site build -> fulfillment task plan with human gates marked.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderSite } from '../sites/render.mjs';
import { findPlaceholders } from '../config.mjs';

const REQUIRED = ['clientId', 'kind', 'company', 'phone', 'ownerPhone', 'ownerEmail', 'state', 'domain', 'tier'];
const TRADE_REQUIRED = ['city', 'serviceAreas', 'license', 'avgJobValue'];

export function validateIntake(intake) {
  const missing = REQUIRED.filter((k) => intake[k] == null || intake[k] === '' || (Array.isArray(intake[k]) && !intake[k].length));
  if (intake.kind !== 'agency') missing.push(...TRADE_REQUIRED.filter((k) => intake[k] == null || intake[k] === '' || (Array.isArray(intake[k]) && !intake[k].length)));
  const placeholders = findPlaceholders(intake);
  // Fictional values that render fine but must never ship.
  for (const [k, v] of Object.entries(intake)) {
    if (k.startsWith('_') || typeof v !== 'string') continue;
    const digits = v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (digits.length === 10 && digits.slice(3, 6) === '555' && digits.slice(6, 8) === '01') placeholders.push(`${k} (fictional 555-01xx number)`);
    else if (digits.length === 10 && digits.slice(0, 3) === '555') placeholders.push(`${k} (fictional 555 number)`);
    else if (/(^|[./@])[a-z0-9-]+\.example\b/i.test(v)) placeholders.push(`${k} (placeholder .example domain)`);
  }
  return { ok: !missing.length && !placeholders.length, missing, placeholders };
}

export function intakeToSite(intake, cfg) {
  return {
    ...intake,
    mode: 'production',
    offer: intake.kind === 'agency' ? cfg.offer : undefined,
    formEndpoint: intake.formEndpoint || '/lead',
    bookingUrl: intake.bookingUrl && !/^TODO/i.test(intake.bookingUrl) ? intake.bookingUrl : undefined,
  };
}

export function fulfillmentPlan(intake, validation) {
  const t = (id, owner, task, gate = false) => ({ id, owner, task, humanGate: gate, status: 'pending' });
  return [
    t('intake', 'Customer Success Manager', validation.ok ? 'Intake complete' : `Chase missing intake: ${[...validation.missing, ...validation.placeholders].join(', ')}`),
    t('brand', 'UI Designer', `Brand tokens ${intake.brand ? JSON.stringify(intake.brand) : '(trade default)'} checked for contrast`),
    t('copy', 'Content Creator', 'Final copy from template + intake facts only'),
    t('seo', 'SEO Specialist', `Service-area pages: ${(intake.serviceAreas || []).join(', ') || 'n/a'}; LocalBusiness schema; GBP categories, services and website link`),
    t('tracking', 'Tracking & Measurement Specialist', `Tracking number ${intake.phone} forwards to ${intake.ownerPhone}; call + form conversion events`),
    t('a2p', 'Legal Compliance Checker', 'Register A2P 10DLC brand + campaign for the texting number (carrier vetting)', true),
    t('speed', 'Agents Orchestrator', 'Point Twilio voice + status webhooks and the site form at the speed-to-lead service'),
    t('build', 'Frontend Developer', `Production build for ${intake.domain}`),
    t('qa', 'Evidence Collector', 'Screenshots, test call, test form, missed-call text, accessibility scan'),
    t('gate', 'Reality Checker', 'GO / NEEDS WORK'),
    t('dns', 'Agents Orchestrator', `DNS cutover for ${intake.domain}`, true),
    t('welcome', 'Customer Success Manager', 'Welcome email + what to expect; Day-14 check-in; Day-30 first report'),
  ];
}

export function onboard(intake, cfg, outDir) {
  const validation = validateIntake(intake);
  const files = renderSite(intakeToSite(intake, cfg));
  const siteDir = path.join(outDir, 'site');
  for (const [f, html] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(siteDir, f)), { recursive: true });
    writeFileSync(path.join(siteDir, f), html);
  }
  const plan = fulfillmentPlan(intake, validation);
  for (const step of plan) if (['brand', 'copy', 'seo', 'build'].includes(step.id)) step.status = 'done';
  writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify({ client: intake.clientId, validation, plan }, null, 2));
  return { validation, plan, siteDir, files: Object.keys(files) };
}
