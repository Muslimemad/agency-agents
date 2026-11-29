// Spec-site generator: lead record -> noindex preview site + audit, written to
// <outDir>/<slug>/. Only facts present on the lead are used.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderSite, slugify } from './render.mjs';

export function leadToSite(lead, cfg, now = new Date()) {
  const expires = new Date(now.getTime() + cfg.offer.previewExpiryDays * 864e5);
  return {
    kind: lead.trade,
    mode: 'preview',
    company: lead.company,
    phone: lead.phone || '(000) 000-0000',
    city: lead.city,
    state: lead.state,
    serviceAreas: lead.city ? [lead.city] : [],
    rating: lead.rating ?? null,
    reviewCount: lead.reviewCount ?? null,
    reviews: lead.reviews || [],
    previewExpires: expires.toISOString().slice(0, 10),
  };
}

export function buildSpecSite(lead, cfg, outDir, now = new Date()) {
  if (!lead.phone) throw new Error(`lead ${lead.id} has no phone; a spec site without a working call button is pointless`);
  const slug = `${slugify(lead.company)}-${slugify(lead.city || lead.state || 'us')}`;
  const site = leadToSite(lead, cfg, now);
  const files = renderSite(site);
  const dir = path.join(outDir, slug);
  for (const [f, html] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), html);
  }
  const base = /^TODO/i.test(cfg.agency.previewBaseUrl) ? 'https://preview.example' : cfg.agency.previewBaseUrl.replace(/\/$/, '');
  return { slug, dir, previewUrl: `${base}/${slug}/`, expires: site.previewExpires };
}
