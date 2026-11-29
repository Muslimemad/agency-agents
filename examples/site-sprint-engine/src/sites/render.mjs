// Static site renderer for spec (preview) sites and production client sites.
// Output is plain HTML + inline CSS, no JS framework: fast on a phone, easy to
// host anywhere (Vercel, Netlify, S3). Returns { "path": "html" }.

import { profileFor } from './templates.mjs';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const telHref = (p) => `tel:+1${String(p).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')}`;

function luminance(hex) {
  const [r, g, b] = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const onColor = (bg) => (contrast(bg, '#FFFFFF') >= 4.5 ? '#FFFFFF' : '#111111');

function css({ primary, accent }) {
  return `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2937;background:#fff}
a{color:${primary}}img{max-width:100%}.wrap{max-width:1080px;margin:0 auto;padding:0 16px}
.preview-bar{background:#111;color:#fff;font-size:14px;text-align:center;padding:8px 12px}
header.top{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #e5e7eb}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:64px}
.brand{font-weight:800;font-size:18px;color:#111;text-decoration:none;line-height:1.2}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 20px;border-radius:10px;font-weight:700;text-decoration:none;border:0;cursor:pointer;font-size:16px}
.btn-call{background:${accent};color:${onColor(accent)}}.btn-primary{background:${primary};color:${onColor(primary)}}
.btn-ghost{background:transparent;color:inherit;border:2px solid currentColor}
.hero{background:${primary};color:${onColor(primary)};padding:40px 0 48px}
.hero h1{font-size:clamp(28px,6vw,46px);line-height:1.1;margin:8px 0 12px}.hero p.lead{font-size:18px;margin:0 0 20px;opacity:.95}
.hero .ctas{display:flex;flex-wrap:wrap;gap:12px}.urgent{font-weight:700;text-transform:uppercase;letter-spacing:.04em;font-size:13px;opacity:.9}
.trust{display:flex;flex-wrap:wrap;gap:16px;margin-top:20px;font-size:15px}.trust span{background:rgba(255,255,255,.14);padding:6px 10px;border-radius:999px}
section{padding:44px 0}section h2{font-size:clamp(22px,4vw,32px);margin:0 0 16px}
.grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.card{border:1px solid #e5e7eb;border-radius:12px;padding:18px;background:#fff}.card h3{margin:0 0 6px;font-size:18px}
.alt{background:#f8fafc}.quote{font-style:italic}.quote b{font-style:normal;display:block;margin-top:8px}
form.quote-form{display:grid;gap:10px;max-width:520px}label{font-weight:600;font-size:14px}
input,select,textarea{width:100%;font:inherit;padding:12px;border:1px solid #cbd5e1;border-radius:8px;min-height:48px}
details{border-bottom:1px solid #e5e7eb;padding:12px 0}summary{font-weight:700;cursor:pointer}
.price{font-size:32px;font-weight:800}.price small{font-size:15px;font-weight:600;color:#64748b}.popular{outline:3px solid ${accent}}
.steps{counter-reset:s;padding:0;margin:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.steps li{list-style:none;counter-increment:s}.steps li::before{content:counter(s);display:inline-grid;place-items:center;width:32px;height:32px;border-radius:50%;background:${primary};color:${onColor(primary)};font-weight:800;margin-bottom:8px}
footer{background:#0f172a;color:#cbd5e1;padding:28px 0 96px;font-size:14px}footer a{color:#fff}
.callbar{position:fixed;left:0;right:0;bottom:0;z-index:9;display:flex;gap:8px;padding:10px 12px;background:#fff;border-top:1px solid #e5e7eb}.callbar .btn{flex:1}
@media(min-width:860px){.callbar{display:none}footer{padding-bottom:28px}}
.muted{color:#64748b;font-size:14px}.btn{white-space:nowrap}header.top .btn{padding:10px 14px}
@media(max-width:480px){header.top .num{display:none}header.top .btn::after{content:'Call'}}`;
}

function quoteForm(site, profile) {
  const live = site.mode === 'production';
  const action = live ? esc(site.formEndpoint || '/lead') : '#';
  return `<form class="quote-form" method="post" action="${action}" ${live ? '' : 'onsubmit="alert(\'Preview only: this form goes live at launch.\');return false"'}>
  <input type="hidden" name="client" value="${esc(site.clientId || '')}">
  <div><label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" required></div>
  <div><label for="f-phone">Phone</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" required></div>
  ${site.kind === 'agency' ? '<div><label for="f-biz">Business name</label><input id="f-biz" name="business" autocomplete="organization" required></div>' : ''}
  <div><label for="f-topic">${site.kind === 'agency' ? 'Your trade' : 'What do you need?'}</label><select id="f-topic" name="topic">${profile.formTopics.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
  <div><label for="f-msg">Details (optional)</label><textarea id="f-msg" name="message" rows="3"></textarea></div>
  <label style="font-weight:400;font-size:13px"><input type="checkbox" name="sms_consent" value="yes" required style="width:auto;min-height:auto"> You agree that ${esc(site.company)} may call or text you about this request. Msg &amp; data rates may apply. Reply STOP to opt out.</label>
  <button class="btn btn-primary" type="submit">${site.kind === 'agency' ? 'Get my free preview site' : 'Get my quote'}</button>
  ${live ? '' : '<p class="muted">Preview only. This form goes live at launch.</p>'}
</form>`;
}

function agencySections(site) {
  const o = site.offer;
  const tiers = Object.values(o.tiers);
  return `
<section id="how"><div class="wrap"><h2>How it works</h2><ol class="steps">
  <li class="card"><h3>We build it first</h3>You get a link to your new site before you pay anything.</li>
  <li class="card"><h3>10-minute form</h3>Logo, license number, service area. We write everything else.</li>
  <li class="card"><h3>Live in 7 days</h3>We move your domain, fix your Google profile and set up tracking.</li>
  <li class="card"><h3>Count the calls</h3>Every month you get a one-page report: calls, quote requests, reviews.</li>
</ol></div></section>
<section class="alt" id="pricing"><div class="wrap"><h2>Pricing</h2><div class="grid">
${tiers.map((t) => `<div class="card${t.label === o.tiers[o.defaultTier].label ? ' popular' : ''}"><h3>${esc(t.label)}${t.label === o.tiers[o.defaultTier].label ? ' · most picked' : ''}</h3><div class="price">$${t.monthly}<small>/mo${t.label === 'Dominate' ? ' + ad spend' : ''}</small></div><p class="muted">Setup $${t.setup}${t.label !== 'Dominate' ? ` · waived if you claim your preview within ${o.setupWaiverDays} days` : ''}</p></div>`).join('')}
</div></div></section>
<section id="guarantee"><div class="wrap"><h2>The ${o.guaranteeDays}-Day Call Guarantee</h2>
<p>During onboarding we set a call-and-lead target for your trade and market. If your new site and Google profile don't hit it in the first ${o.guaranteeDays} days after launch, we keep working for free until they do. Still not there by day ${o.refundDay}? Your setup fee comes back.</p>
<p class="muted">Your side: answer or return leads during business hours, and keep the tracking number and site link on your Google profile.</p></div></section>`;
}

function page(site, profile, { title, h1, lead, path = '/', extraHead = '' }) {
  const { primary, accent } = { ...profile.palette, ...(site.brand || {}) };
  const preview = site.mode !== 'production';
  const canonical = site.domain ? `https://${site.domain}${path}` : '';
  const ld = !preview && site.kind !== 'agency' ? `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'HomeAndConstructionBusiness', name: site.company, telephone: site.phone,
    url: canonical || undefined, areaServed: (site.serviceAreas || []).map((c) => ({ '@type': 'City', name: c })),
    address: site.city ? { '@type': 'PostalAddress', addressLocality: site.city, addressRegion: site.state } : undefined,
    aggregateRating: site.rating && site.reviewCount ? { '@type': 'AggregateRating', ratingValue: site.rating, reviewCount: site.reviewCount } : undefined,
  })}</script>` : '';
  const ratingChip = site.rating && site.reviewCount ? `<span>★ ${site.rating} from ${site.reviewCount} Google reviews</span>` : '';
  const licenseChip = site.license ? `<span>Licensed · ${esc(site.license)}</span>` : '';
  const reviews = (site.reviews || []).slice(0, 3);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(lead)}">
${preview ? '<meta name="robots" content="noindex,nofollow">' : canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<style>${css({ primary, accent })}</style>${ld}${extraHead}</head>
<body>
${preview ? `<div class="preview-bar">Preview built for ${esc(site.company)}. Not live.${site.previewExpires ? ` Expires ${esc(site.previewExpires)}.` : ''}</div>` : ''}
<header class="top"><div class="wrap"><a class="brand" href="${preview ? '#' : '/'}">${esc(site.company)}</a>
<a class="btn btn-call" href="${telHref(site.phone)}" data-track="call-header" aria-label="Call ${esc(site.phone)}">📞 <span class="num">${esc(site.phone)}</span></a></div></header>
<main>
<section class="hero"><div class="wrap">
  <div class="urgent">${esc(profile.urgent)}</div>
  <h1>${esc(h1)}</h1><p class="lead">${esc(lead)}</p>
  <div class="ctas"><a class="btn btn-call" href="${telHref(site.phone)}" data-track="call-hero">📞 Call ${esc(site.phone)}</a>
  <a class="btn btn-ghost" href="#quote">${site.kind === 'agency' ? 'Get my free preview site' : 'Get a quote in 60 seconds'}</a>${site.bookingUrl ? `<a class="btn btn-ghost" href="${esc(site.bookingUrl)}">Book a 15-min call</a>` : ''}</div>
  <div class="trust">${ratingChip}${licenseChip}${site.financing ? '<span>Financing available</span>' : ''}${site.hours ? `<span>${esc(site.hours)}</span>` : ''}</div>
</div></section>
<section id="services"><div class="wrap"><h2>${site.kind === 'agency' ? "What's included" : `${esc(site.company)} services`}</h2><div class="grid">
${(site.services || profile.services).map((s) => `<div class="card"><h3>${esc(s)}</h3>${site.kind === 'agency' ? '' : `<p class="muted">${esc(site.city ? `Serving ${site.city} and nearby` : 'Call for availability')}</p>`}</div>`).join('')}
</div></div></section>
${site.kind === 'agency' ? agencySections(site) : ''}
${reviews.length ? `<section class="alt" id="reviews"><div class="wrap"><h2>What customers say</h2><div class="grid">${reviews.map((r) => `<div class="card quote">“${esc(r.text)}”<b>${esc(r.author)}${r.source ? ` · via ${esc(r.source)}` : ''}</b></div>`).join('')}</div></div></section>` : ''}
${site.serviceAreas?.length && site.kind !== 'agency' ? `<section id="areas"><div class="wrap"><h2>Service area</h2><p>${site.serviceAreas.map((c) => (preview ? esc(c) : `<a href="/areas/${slugify(c)}.html">${esc(c)}</a>`)).join(' · ')}</p></div></section>` : ''}
<section class="alt" id="quote"><div class="wrap"><h2>${site.kind === 'agency' ? 'Get your free preview site' : 'Get a quote'}</h2>
<p>${site.kind === 'agency' ? 'Tell us your business name and number. We build your new site and send you the link, free.' : 'Tell us what is going on and we will call you right back.'}</p>
${quoteForm(site, profile)}</div></section>
${preview && site.kind !== 'agency' ? '' : `<section id="faq"><div class="wrap"><h2>Questions</h2>${(site.faqs || profile.faqs).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>`}
</main>
<footer><div class="wrap"><p><b>${esc(site.company)}</b>${site.city ? ` · ${esc(site.city)}, ${esc(site.state)}` : ''} · <a href="${telHref(site.phone)}">${esc(site.phone)}</a>${site.license ? ` · License ${esc(site.license)}` : ''}</p>
${site.postalAddress ? `<p>${esc(site.postalAddress)}</p>` : ''}<p>© ${new Date().getFullYear()} ${esc(site.legalName || site.company)}</p></div></footer>
<div class="callbar"><a class="btn btn-call" href="${telHref(site.phone)}" data-track="call-sticky">📞 Call now</a><a class="btn btn-primary" href="#quote">${site.kind === 'agency' ? 'Free preview' : 'Get a quote'}</a></div>
${!preview && site.analyticsSnippet ? site.analyticsSnippet : ''}
</body></html>`;
}

export function renderSite(site) {
  const profile = profileFor(site.kind);
  const files = {};
  const where = site.city ? ` in ${site.city}, ${site.state}` : '';
  const h1 = site.headline || (site.kind === 'agency' ? profile.promise : `${profile.promise}${where}`);
  const lead = site.subhead || (site.kind === 'agency'
    ? 'Built for roofing, HVAC, plumbing and electrical contractors. Every call tracked. If it misses the call target in 60 days, we work free until it hits.'
    : `Tap to call ${site.company}, or send a quick request and get a call back.`);
  files['index.html'] = page(site, profile, { title: `${site.company}${site.kind === 'agency' ? ' · Websites that book jobs' : ` · ${profile.noun[0].toUpperCase()}${profile.noun.slice(1)}${where}`}`, h1, lead });
  if (site.mode === 'production' && site.kind !== 'agency') {
    for (const area of site.serviceAreas || []) {
      files[`areas/${slugify(area)}.html`] = page(site, profile, {
        path: `/areas/${slugify(area)}.html`,
        title: `${profile.noun[0].toUpperCase()}${profile.noun.slice(1)} in ${area}, ${site.state} · ${site.company}`,
        h1: `${profile.promise} in ${area}`,
        lead: `${site.company} serves homeowners in ${area}. Tap to call or request a quote.`,
      });
    }
  }
  if (site.mode === 'production') {
    files['thanks.html'] = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Thanks · ${esc(site.company)}</title><style>${css({ ...profileFor(site.kind).palette, ...(site.brand || {}) })}</style></head><body><main class="wrap" style="padding:48px 16px"><h1>Got it. We'll call you shortly.</h1><p>Need us now? <a class="btn btn-call" href="${telHref(site.phone)}">📞 ${esc(site.phone)}</a></p></main></body></html>`;
    files['robots.txt'] = `User-agent: *\nAllow: /\n${site.domain ? `Sitemap: https://${site.domain}/sitemap.xml\n` : ''}`;
    if (site.domain) files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(files).filter((f) => f.endsWith('.html') && f !== 'thanks.html').map((f) => `<url><loc>https://${site.domain}/${f === 'index.html' ? '' : f}</loc></url>`).join('')}</urlset>\n`;
  } else {
    files['robots.txt'] = 'User-agent: *\nDisallow: /\n';
  }
  return files;
}
