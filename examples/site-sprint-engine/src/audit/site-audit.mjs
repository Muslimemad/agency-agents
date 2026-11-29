// Website audit: the "Missed-Jobs Audit" scorecard. Works on raw HTML so it can
// run offline (fixtures) or on a live fetch. Each check maps to a reason a
// homeowner on a phone fails to call.

export function auditHtml(html, { url = '', loadMs = null, now = new Date() } = {}) {
  const lower = html.toLowerCase();
  const bodyStart = Math.max(0, lower.indexOf('<body'));
  const body = lower.slice(bodyStart);
  const firstScreen = body.slice(0, Math.max(2500, Math.floor(body.length * 0.15)));
  const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => +m[1]);
  const copyrightYear = years.length ? Math.max(...years) : null;

  const checks = {
    https: url ? url.startsWith('https://') : null,
    mobileViewport: /<meta[^>]+name=["']viewport["']/.test(lower),
    tapToCall: /href=["']tel:/.test(lower),
    tapToCallAboveFold: /href=["']tel:/.test(firstScreen),
    quoteForm: /<form[\s>]/.test(lower) && /(<input|<textarea)/.test(lower),
    reviewsShown: /review|testimonial|★|stars?/.test(lower),
    licenseShown: /licen[cs]e[d]?\s*(#|no\.?|number)|lic\.?\s*#/.test(lower),
    fresh: copyrightYear ? now.getFullYear() - copyrightYear <= 2 : null,
    lightweight: html.length < 600_000,
    fast: loadMs == null ? null : loadMs < 3000,
  };

  const issues = [];
  if (checks.mobileViewport === false) issues.push("isn't built for phones (no mobile viewport)");
  if (checks.tapToCall === false) issues.push('has no tap-to-call button');
  else if (checks.tapToCallAboveFold === false) issues.push('hides the call button below the first screen');
  if (checks.quoteForm === false) issues.push('has no quote form');
  if (checks.https === false) issues.push('shows a "Not secure" warning (no HTTPS)');
  if (checks.fast === false) issues.push(`takes ${(loadMs / 1000).toFixed(1)}s to load`);
  if (checks.fresh === false) issues.push(`still says © ${copyrightYear}`);
  if (checks.licenseShown === false) issues.push("doesn't show your license number");

  const weights = { https: 10, mobileViewport: 20, tapToCall: 15, tapToCallAboveFold: 10, quoteForm: 15, reviewsShown: 10, licenseShown: 5, fresh: 5, lightweight: 5, fast: 5 };
  let got = 0, possible = 0;
  for (const [k, w] of Object.entries(weights)) {
    if (checks[k] == null) continue;
    possible += w;
    if (checks[k]) got += w;
  }
  return { url, checks, issues, copyrightYear, score: possible ? Math.round((got / possible) * 100) : 0 };
}

/** Fetch a live site and audit it. Returns { reachable:false } instead of throwing. */
export async function auditUrl(url, { timeoutMs = 10000, fetchImpl = fetch } = {}) {
  if (!url) return { url, reachable: false, issues: ['has no website'], score: 0, checks: {} };
  const started = Date.now();
  try {
    const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (site audit)' } });
    const html = await res.text();
    const result = auditHtml(html, { url: res.url || url, loadMs: Date.now() - started });
    return { ...result, reachable: res.ok, status: res.status };
  } catch (err) {
    return { url, reachable: false, error: String(err.message || err), issues: ["didn't load when we tried it"], score: 0, checks: {} };
  }
}
