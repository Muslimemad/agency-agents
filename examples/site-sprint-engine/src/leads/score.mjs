// ICP score (0-100) from the playbook, adapted for ListKit data. ListKit gives
// owner contacts but usually no Google rating, so an unknown rating is neutral
// instead of a penalty, and the site audit carries more of the weight.

const FRANCHISE = /\b(one hour|mr\.? rooter|roto-?rooter|service experts|aire serv|benjamin franklin|mister sparky|mr\.? electric|horizon services|leaf ?filter)\b/i;

export function scoreLead(lead, audit) {
  const parts = [];
  const add = (pts, why) => parts.push({ pts, why });

  if (FRANCHISE.test(lead.company)) add(-100, 'franchise / national brand');
  if (lead.rating != null && lead.rating < 3.8) add(-40, `rating ${lead.rating} < 3.8`);
  if (lead.rating != null && lead.rating >= 4.3 && (lead.reviewCount ?? 0) >= 25) add(25, 'strong reviews');
  else if (lead.rating == null) add(10, 'reviews unknown (neutral)');

  if (!audit || audit.reachable === false) add(30, 'no working website');
  else {
    if (audit.checks.mobileViewport === false || audit.checks.fast === false) add(15, 'slow or not mobile-ready');
    if (audit.checks.tapToCall === false || audit.checks.tapToCallAboveFold === false) add(15, 'no call button on the first screen');
    if (audit.checks.quoteForm === false) add(10, 'no quote form');
    if (audit.checks.https === false) add(5, 'no HTTPS');
    if (audit.checks.fresh === false) add(5, 'outdated site');
    if (audit.score >= 85) add(-20, 'site already strong');
  }
  if (lead.employees != null && lead.employees >= 3 && lead.employees <= 50) add(10, `${lead.employees} employees`);
  if (/owner|founder|president|ceo|principal/i.test(lead.title || '')) add(10, 'decision maker');

  const score = Math.max(0, Math.min(100, parts.reduce((s, p) => s + p.pts, 0)));
  return { score, parts };
}

export function tierFor(score, cfg) {
  if (score >= cfg.outreach.minScoreForSpecSite) return 'A';
  if (score >= cfg.outreach.minScoreForAuditOnly) return 'B';
  return 'C';
}
