// Launch QA (Evidence Collector) + launch gate (Reality Checker).
// Static checks always run. Browser checks (real layout, screenshots) run when
// Playwright is installed; otherwise they are reported as NOT RUN, which the
// gate counts as missing evidence.

import { readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { contrast } from '../sites/render.mjs';
import { profileFor } from '../sites/templates.mjs';

const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? walk(path.join(dir, f)).map((x) => path.join(f, x)) : [f]));

export function staticChecks(siteDir, intake, validation) {
  const pages = walk(siteDir).filter((f) => f.endsWith('.html'));
  const html = Object.fromEntries(pages.map((p) => [p, readFileSync(path.join(siteDir, p), 'utf8')]));
  const idx = html['index.html'] || '';
  const r = [];
  const check = (name, pass, evidence) => r.push({ name, pass, evidence });
  const { primary, accent } = { ...profileFor(intake.kind).palette, ...(intake.brand || {}) };

  check('real business data (no TODO placeholders)', validation.ok, validation.ok ? 'intake complete' : `missing/placeholder: ${[...validation.missing, ...validation.placeholders].join(', ')}`);
  check('every page indexable (no noindex)', pages.filter((p) => p !== 'thanks.html').every((p) => !/name="robots" content="noindex/.test(html[p])), pages.join(', '));
  check('mobile viewport on every page', pages.every((p) => /name="viewport"/.test(html[p])), `${pages.length} pages`);
  check('tap-to-call in header + hero + sticky bar', ['call-header', 'call-hero', 'call-sticky'].every((t) => idx.includes(`data-track="${t}"`)), 'data-track markers');
  check('tel: links use E.164', (idx.match(/href="tel:([^"]+)"/g) || []).every((m) => /tel:\+1\d{10}"/.test(m)), (idx.match(/href="tel:[^"]+"/) || ['none'])[0]);
  check('quote form posts to speed-to-lead endpoint', /<form class="quote-form" method="post" action="(?!#)[^"]+"/.test(idx), (idx.match(/action="[^"]*"/) || ['none'])[0]);
  check('SMS consent on form', /name="sms_consent"/.test(idx), 'consent checkbox');
  check('license shown', intake.kind === 'agency' || (intake.license && idx.includes(intake.license)), intake.license || 'n/a (agency)');
  check('service-area pages built', intake.kind === 'agency' || (intake.serviceAreas || []).every((c) => pages.some((p) => p.startsWith('areas/') && p.includes(c.toLowerCase().replace(/[^a-z0-9]+/g, '-')))), pages.filter((p) => p.startsWith('areas/')).join(', ') || 'n/a');
  check('brand contrast ≥ 4.5:1 (button text)', Math.max(contrast(primary, '#FFFFFF'), contrast(primary, '#111111')) >= 4.5 && Math.max(contrast(accent, '#FFFFFF'), contrast(accent, '#111111')) >= 4.5, `primary ${primary}, accent ${accent}`);
  check('page weight < 100 KB', Object.values(html).every((h) => Buffer.byteLength(h) < 100_000), `${Math.round(Buffer.byteLength(idx) / 1024)} KB index`);
  check('form inputs labelled', (idx.match(/<input id="([^"]+)"/g) || []).every((m) => idx.includes(`for="${m.match(/id="([^"]+)"/)[1]}"`)), 'label[for] per input');
  return r;
}

export async function browserChecks(siteDir, shotsDir) {
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
    try { ({ chromium } = createRequire(path.join(process.execPath, '../../lib/node_modules/'))('playwright')); } catch { return [{ name: 'browser checks', pass: null, evidence: 'NOT RUN: playwright not installed' }]; }
  }
  mkdirSync(shotsDir, { recursive: true });
  const url = `file://${path.resolve(siteDir, 'index.html')}`;
  const browser = await chromium.launch();
  const r = [];
  try {
    for (const [label, viewport] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(url);
      const shot = path.join(shotsDir, `${label}.png`);
      await page.screenshot({ path: shot });
      await page.screenshot({ path: path.join(shotsDir, `${label}-full.png`), fullPage: true });
      const call = await page.locator('[data-track="call-hero"]').boundingBox();
      r.push({ name: `${label}: call button above the fold`, pass: !!call && call.y + call.height <= viewport.height, evidence: call ? `y=${Math.round(call.y)} h=${Math.round(call.height)} in ${viewport.height}px; ${shot}` : 'not found' });
      const small = await page.$$eval('a.btn,button', (els) => els.filter((e) => e.offsetParent && (e.getBoundingClientRect().height < 44)).length);
      r.push({ name: `${label}: tap targets ≥ 44px`, pass: small === 0, evidence: `${small} undersized` });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      r.push({ name: `${label}: no horizontal scroll`, pass: !overflow, evidence: overflow ? 'page wider than viewport' : 'ok' });
      r.push({ name: `${label}: no script errors`, pass: errors.length === 0, evidence: errors.join('; ') || 'none' });
      await page.close();
    }
  } finally { await browser.close(); }
  return r;
}

/** Reality Checker: GO only if every check has passing evidence. Defaults to NEEDS WORK. */
export function gate(results) {
  const failed = results.filter((x) => x.pass === false);
  const notRun = results.filter((x) => x.pass == null);
  return { verdict: failed.length || notRun.length ? 'NEEDS WORK' : 'GO', failed: failed.map((f) => f.name), notRun: notRun.map((f) => f.name) };
}
