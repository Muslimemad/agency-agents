// ListKit lead import.
//
// ListKit exports leads as CSV (Order History -> Download). The exact column
// names were not verifiable from this environment, so this adapter maps by
// header *aliases*, not fixed names. Run `sprint import --dry-run` on a real
// export first: it prints which headers mapped and which were ignored, and
// fails if email or company is missing. Add any unmapped header to ALIASES.

import { parseCsv } from './csv.mjs';

export const ALIASES = {
  firstName: ['first name', 'firstname', 'first_name', 'contact first name'],
  lastName: ['last name', 'lastname', 'last_name', 'contact last name'],
  fullName: ['name', 'full name', 'contact name'],
  title: ['title', 'job title', 'position'],
  email: ['email', 'email address', 'work email', 'business email', 'contact email'],
  emailStatus: ['email status', 'verification status', 'email verification', 'status'],
  company: ['company', 'company name', 'organization', 'organization name', 'account name', 'business name'],
  website: ['website', 'company website', 'domain', 'company domain', 'url', 'website url'],
  phone: ['phone', 'company phone', 'phone number', 'business phone', 'mobile phone', 'direct phone'],
  city: ['city', 'company city', 'location city'],
  state: ['state', 'company state', 'region', 'state/region', 'location state'],
  industry: ['industry', 'sub industry', 'company industry', 'keywords', 'category'],
  employees: ['employees', 'employee count', '# employees', 'company size', 'headcount', 'number of employees'],
  linkedin: ['linkedin', 'linkedin url', 'person linkedin url', 'linkedin profile'],
  rating: ['rating', 'google rating', 'stars'],
  reviewCount: ['reviews', 'review count', 'google reviews', 'number of reviews'],
};

const norm = (h) => h.toLowerCase().replace(/[^a-z0-9#/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function mapHeaders(headers) {
  const mapping = {};
  const used = new Set();
  for (const [field, aliases] of Object.entries(ALIASES)) {
    const hit = headers.find((h) => !used.has(h) && aliases.includes(norm(h)));
    if (hit) { mapping[field] = hit; used.add(hit); }
  }
  return { mapping, unmapped: headers.filter((h) => !used.has(h)) };
}

const TRADE_PATTERNS = [
  ['roofing', /roof/i],
  ['hvac', /hvac|heating|air condition|cooling|furnace|heat pump/i],
  ['plumbing', /plumb|drain|sewer|water heater/i],
  ['electrical', /electric/i],
];

export function detectTrade(...texts) {
  const t = texts.filter(Boolean).join(' ');
  for (const [trade, re] of TRADE_PATTERNS) if (re.test(t)) return trade;
  return null;
}

export function normalizeWebsite(url) {
  if (!url) return '';
  let u = url.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try {
    const parsed = new URL(u);
    return `${parsed.protocol}//${parsed.hostname.replace(/^www\./, '')}`;
  } catch { return ''; }
}

export const normalizePhone = (p) => {
  const d = (p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : '';
};

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export function importListKit(csvText, { source = 'listkit' } = {}) {
  const rows = parseCsv(csvText);
  if (!rows.length) return { leads: [], mapping: {}, unmapped: [], rejected: [] };
  const { mapping, unmapped } = mapHeaders(Object.keys(rows[0]));
  for (const required of ['email', 'company']) {
    if (!mapping[required]) throw new Error(`ListKit CSV has no column for "${required}". Headers: ${Object.keys(rows[0]).join(', ')}`);
  }
  const get = (row, f) => (mapping[f] ? row[mapping[f]] : '');
  const leads = [];
  const rejected = [];
  for (const row of rows) {
    let firstName = get(row, 'firstName');
    let lastName = get(row, 'lastName');
    if (!firstName && get(row, 'fullName')) {
      const parts = get(row, 'fullName').split(/\s+/);
      firstName = parts[0];
      lastName = parts.slice(1).join(' ');
    }
    const email = get(row, 'email').toLowerCase();
    const company = get(row, 'company');
    const status = get(row, 'emailStatus').toLowerCase();
    const trade = detectTrade(get(row, 'industry'), company, get(row, 'title'));
    const lead = {
      source,
      firstName, lastName,
      title: get(row, 'title'),
      email,
      emailVerified: status ? /valid|verified|deliverable/.test(status) && !/invalid|undeliverable/.test(status) : null,
      company,
      website: normalizeWebsite(get(row, 'website')),
      phone: normalizePhone(get(row, 'phone')),
      city: get(row, 'city'),
      state: get(row, 'state').toUpperCase().slice(0, 2),
      trade,
      employees: num(get(row, 'employees')),
      rating: num(get(row, 'rating')),
      reviewCount: num(get(row, 'reviewCount')),
      linkedin: get(row, 'linkedin'),
    };
    const reason = !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? 'bad email'
      : lead.emailVerified === false ? 'email not verified'
      : !company ? 'no company'
      : !trade ? 'not a target trade'
      : null;
    (reason ? rejected : leads).push(reason ? { ...lead, reason } : lead);
  }
  return { leads, mapping, unmapped, rejected };
}
