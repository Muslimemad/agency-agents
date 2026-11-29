// 4-step cold email sequence (Sales Outreach) + compliance lint (Legal
// Compliance Checker) + export for the ListKit Email Engine.
//
// Two export shapes:
//  - campaign.csv: contact columns + custom variables, for an engine that holds
//    the templates and merges {{variables}} itself (paste TEMPLATES into it).
//  - rendered.csv: every step fully rendered per lead, for engines that take
//    per-lead copy. Confirm which your ListKit workspace supports and its merge
//    tag syntax; {{snake_case}} below is the common convention.

import { toCsv } from '../leads/csv.mjs';

const ANCHOR_JOB = {
  plumbing: { name: 'water heater install', value: 1500, subject: 'one water heater', urgent: 'water on the floor', noun: 'plumber' },
  hvac: { name: 'system swap', value: 9000, subject: 'one system swap', urgent: 'the AC dies in July', noun: 'HVAC company' },
  roofing: { name: 'roof replacement', value: 12000, subject: 'one roof', urgent: 'a leak after a storm', noun: 'roofer' },
  electrical: { name: 'panel upgrade', value: 2500, subject: 'one panel upgrade', urgent: 'half the house loses power', noun: 'electrician' },
};

export const TEMPLATES = [
  {
    day: 0,
    subject: 'built a new site for {{company}}',
    body: `Hi {{first_name}},

I was looking for a {{trade_noun}} in {{city}} and found {{company}}.

The catch: on a phone, your site {{top_issue}}. When it's {{urgent_moment}}, people call the first company they can tap.

So I built you a new one. It's already done:
{{preview_url}}

If you like it, it can be live this week. If not, no problem. It comes down on its own in 14 days.

{{sender_first_name}}
{{agency_name}} · {{agency_address}}
(Reply "no" and I won't email again.)`,
  },
  {
    day: 3,
    subject: 're: {{company}}',
    body: `{{first_name}}, the new one has a call button on every screen and a 60-second quote form, and it texts back anyone who calls while you're on a job.

Preview's still up: {{preview_url}}

{{sender_first_name}}
(Reply "no" and I won't email again.)`,
  },
  {
    day: 7,
    subject: '{{anchor_subject}}',
    body: `{{first_name}}, the honest math:

The site + missed-call text-back is \${{price}}/mo. One {{anchor_job}} covers about {{months_covered}} months of it.

And if it doesn't hit the call target we set together in 60 days, we work free until it does.

Claim it (2 minutes): {{claim_url}}
Or grab 15 min with me: {{booking_url}}

{{sender_first_name}}
{{agency_name}} · {{agency_address}}
(Reply "no" and I won't email again.)`,
  },
  {
    day: 12,
    subject: 'taking it down',
    body: `{{first_name}}, I'll take the {{company}} preview down on {{expiry_date}} so it doesn't sit out there with your name on it.

If now's not the time, reply "later" and I'll check back in a few months.

{{sender_first_name}}
(Reply "no" and I won't email again.)`,
  },
];

// B-tier: no preview was built, so the copy must not claim one was. It offers
// to build it; a "yes" reply routes as interested and triggers a spec site.
export const AUDIT_TEMPLATES = [
  {
    day: 0,
    subject: '{{company}} on a phone',
    body: `Hi {{first_name}},

I looked up {{company}} the way a homeowner in {{city}} would, on a phone. Your site {{top_issue}}. When it's {{urgent_moment}}, people call the first company they can tap.

Want me to build you a new version, free, so you can see the difference? Reply "yes" and I'll send the link in a couple of days. No call needed.

{{sender_first_name}}
{{agency_name}} · {{agency_address}}
(Reply "no" and I won't email again.)`,
  },
  {
    day: 5,
    subject: 're: {{company}} on a phone',
    body: `{{first_name}}, quick follow-up. The offer stands: I build a new site for {{company}} for free, you look at it, and you decide. Just reply "yes".

{{sender_first_name}}
(Reply "no" and I won't email again.)`,
  },
];

export function variablesFor(lead, ctx, cfg) {
  const job = ANCHOR_JOB[lead.trade];
  const tier = cfg.offer.tiers[cfg.offer.defaultTier];
  const val = (v, fallback) => (v && !/^TODO/i.test(v) ? v : fallback);
  return {
    email: lead.email,
    first_name: lead.firstName || 'there',
    last_name: lead.lastName || '',
    company: lead.company,
    city: lead.city || 'your area',
    trade_noun: job.noun,
    urgent_moment: job.urgent,
    top_issue: ctx.topIssue,
    preview_url: ctx.previewUrl,
    expiry_date: ctx.expires,
    price: tier.monthly,
    anchor_job: job.name,
    anchor_subject: job.subject,
    months_covered: Math.max(1, Math.floor(job.value / tier.monthly)),
    claim_url: `${val(cfg.agency.claimBaseUrl, '{{claim_url}}')}/${ctx.slug}`,
    booking_url: val(cfg.agency.bookingUrl, '{{booking_url}}'),
    sender_first_name: val(cfg.agency.senderFirstName, '{{sender_first_name}}'),
    agency_name: cfg.agency.name,
    agency_address: val(cfg.agency.postalAddress, '{{agency_address}}'),
  };
}

export const merge = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : m));

const BANNED = [/guarantee[ds]? (?:#|number )?1/i, /#1 on google/i, /rank (?:you )?first/i, /free money/i, /act now/i, /\bRE:\s*your (?:order|invoice)/i];

/** Returns a list of compliance problems for one rendered email (empty = pass). */
export function lintEmail({ subject, body }, step) {
  const problems = [];
  if (/\{\{\w+\}\}/.test(subject + body)) problems.push(`unfilled merge tags: ${[...new Set((subject + body).match(/\{\{\w+\}\}/g))].join(', ')}`);
  if (!/reply "no"/i.test(body)) problems.push('missing opt-out line');
  if (/https?:\/\/[^\s/]*\.example\b/.test(body)) problems.push('placeholder URL (*.example) in email');
  if (step === 0 && !/·\s*\S.+\d{5}/.test(body)) problems.push('first touch needs the postal address (street, city, state ZIP)');
  for (const re of BANNED) if (re.test(subject + ' ' + body)) problems.push(`banned claim: ${re}`);
  const words = body.split(/\s+/).length;
  if (words > 120) problems.push(`too long (${words} words)`);
  if (/https?:\/\/\S+/g.test(body) && (body.match(/https?:\/\/\S+/g) || []).length > 2) problems.push('more than 2 links (deliverability)');
  return problems;
}

export function renderSequence(lead, ctx, cfg) {
  const vars = variablesFor(lead, ctx, cfg);
  const hasPreview = Boolean(ctx.previewUrl);
  const templates = hasPreview ? TEMPLATES : AUDIT_TEMPLATES;
  return templates.map((t, i) => {
    const email = { step: i + 1, day: hasPreview ? (cfg.outreach.sequenceDays[i] ?? t.day) : t.day, subject: merge(t.subject, vars), body: merge(t.body, vars) };
    const problems = lintEmail(email, i);
    if (!hasPreview && /built you|already done|preview/i.test(email.body)) problems.push('audit-only email claims a preview exists');
    return { ...email, problems };
  });
}

/** One export per campaign: "spec-site" (A tier, 4 steps) and "audit" (B tier, 2 steps). */
export function exportCampaign(rows) {
  const campaignCols = ['email', 'first_name', 'last_name', 'company', 'city', 'trade_noun', 'urgent_moment', 'top_issue', 'preview_url', 'expiry_date', 'price', 'anchor_job', 'anchor_subject', 'months_covered', 'claim_url'];
  const out = {};
  for (const [name, group] of Object.entries(Object.groupBy(rows, (r) => (r.vars.preview_url ? 'spec-site' : 'audit')))) {
    const steps = Math.max(...group.map((r) => r.emails.length));
    const renderedCols = ['email', ...Array.from({ length: steps }, (_, i) => [`step${i + 1}_day`, `step${i + 1}_subject`, `step${i + 1}_body`]).flat()];
    out[name] = {
      campaign: toCsv(group.map((r) => r.vars), campaignCols),
      rendered: toCsv(group.map((r) => Object.fromEntries([['email', r.vars.email], ...r.emails.flatMap((e) => [[`step${e.step}_day`, e.day], [`step${e.step}_subject`, e.subject], [`step${e.step}_body`, e.body]])])), renderedCols),
      count: group.length,
    };
  }
  return out;
}

/** Spread today's sends across the bundle's inboxes without exceeding the per-inbox cap. */
export function planSends(count, cfg) {
  const cap = cfg.outreach.inboxes * cfg.outreach.sendsPerInboxPerDay;
  const today = Math.min(count, cap);
  return { today, deferred: count - today, perInbox: Math.ceil(today / cfg.outreach.inboxes), capacity: cap };
}
