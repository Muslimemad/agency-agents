import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(file = path.join(ROOT, 'engine.config.json')) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Walk an object and return the dotted paths of every value still marked TODO. */
export function findPlaceholders(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' && /^TODO\b/i.test(v.trim())) out.push(key);
    else if (v && typeof v === 'object') out.push(...findPlaceholders(v, key));
  }
  return out;
}

/** Daily send capacity of the ListKit bundle inboxes, as configured. */
export function dailyCapacity(cfg) {
  return cfg.outreach.inboxes * cfg.outreach.sendsPerInboxPerDay;
}
