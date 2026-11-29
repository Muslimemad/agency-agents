// Monthly Booked-Jobs Report (Analytics Reporter). Counts come only from logged
// events; the dollar figure is labelled as an estimate from the client's own
// average job value and close rate.

import { readFileSync, existsSync } from 'node:fs';
import { esc } from '../sites/render.mjs';

export function readEvents(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export function summarize(events, { clientId, month, baseline = null, extras = {} }) {
  const mine = events.filter((e) => e.client === clientId && e.at.startsWith(month));
  const count = (t) => mine.filter((e) => e.type === t).length;
  const calls = count('call');
  const leads = count('form_lead');
  return {
    month, calls, leads,
    simulated: mine.some((e) => e.simulated),
    missedCalls: count('missed_call'),
    missedSaved: count('missed_call_texted'),
    answered: count('call_answered'),
    reviewsGained: extras.reviewsGained ?? null,
    rating: extras.rating ?? null,
    reviewCount: extras.reviewCount ?? null,
    bookedJobs: extras.bookedJobs ?? null, // from ServiceTitan / Jobber / Housecall Pro when connected
    changeVsBaseline: baseline ? Math.round(((calls + leads - baseline) / baseline) * 100) : null,
  };
}

export function renderReport(s, client, { guaranteeTarget = null, guaranteeSoFar = null, nextMonth = [] } = {}) {
  const opportunities = s.calls + s.leads;
  const est = client.avgJobValue && client.closeRate ? Math.round(opportunities * client.closeRate * client.avgJobValue) : null;
  const monthName = new Date(`${s.month}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const row = (icon, label, value) => `<tr><td>${icon}</td><td>${label}</td><td class="n">${value}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(client.company)} · ${monthName} results</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f8fafc;color:#0f172a}main{max-width:560px;margin:0 auto;padding:24px 16px}
h1{font-size:22px;margin:0}p.sub{color:#64748b;margin:4px 0 16px}.big{font-size:44px;font-weight:800;line-height:1}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:12px 0}table{width:100%;border-collapse:collapse}td{padding:8px 4px;border-bottom:1px solid #f1f5f9}td.n{text-align:right;font-weight:700}
.ok{color:#15803d;font-weight:700}.muted{color:#64748b;font-size:13px}</style></head><body><main>
${s.simulated ? '<div class="card" style="background:#fef3c7;border-color:#f59e0b"><b>Test report.</b> Built from simulated calls and form fills to check the system end to end. These are not real results.</div>' : ''}
<h1>${esc(client.company)}</h1><p class="sub">${monthName} results</p>
<div class="card"><div class="big">${opportunities}</div><div>calls + quote requests from your site and Google profile${s.changeVsBaseline != null ? ` <b>(${s.changeVsBaseline >= 0 ? '▲' : '▼'} ${Math.abs(s.changeVsBaseline)}% vs. before launch)</b>` : ''}</div></div>
<div class="card"><table>
${row('📞', 'Phone calls', s.calls)}
${row('💬', 'Missed calls saved by text-back', `${s.missedSaved} of ${s.missedCalls}`)}
${row('📝', 'Quote requests', s.leads)}
${s.bookedJobs != null ? row('🧰', 'Booked jobs (from your job software)', s.bookedJobs) : ''}
${s.reviewsGained != null ? row('⭐', 'New Google reviews', `${s.reviewsGained}${s.rating ? ` (now ${s.rating}★ / ${s.reviewCount})` : ''}`) : ''}
</table></div>
${est != null ? `<div class="card"><b>Estimated value: ~$${est.toLocaleString('en-US')}</b><div class="muted">${opportunities} opportunities × your ${Math.round(client.closeRate * 100)}% close rate × your $${client.avgJobValue.toLocaleString('en-US')} average job. An estimate, not booked revenue.</div></div>` : ''}
${guaranteeTarget ? `<div class="card">Guarantee target: ${guaranteeTarget} calls + leads in 60 days → ${guaranteeSoFar >= guaranteeTarget ? '<span class="ok">✅ hit</span>' : `${guaranteeSoFar} so far`}</div>` : ''}
${nextMonth.length ? `<div class="card"><b>Next month</b><ul>${nextMonth.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
<p class="muted">Counts come from your tracking number and site form. Questions? Reply to this email.</p>
</main></body></html>`;
}
