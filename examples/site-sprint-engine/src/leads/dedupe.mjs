// Dedupe incoming leads against each other and the CRM, and drop suppressed contacts.

const companyKey = (l) => `${(l.website || '').replace(/^https?:\/\//, '') || l.company.toLowerCase().replace(/[^a-z0-9]/g, '')}|${(l.state || '').toLowerCase()}`;
const domainOf = (email) => email.split('@')[1] || '';

/**
 * @param {object[]} incoming normalized leads
 * @param {object} ctx { existing: lead[], suppression: Set<string> of emails or @domains }
 * One contact per company: the first (usually the owner) wins.
 */
export function dedupe(incoming, { existing = [], suppression = new Set() } = {}) {
  const seenEmails = new Set(existing.map((l) => l.email));
  const seenCompanies = new Set(existing.map(companyKey));
  const kept = [];
  const dropped = [];
  for (const lead of incoming) {
    const why = suppression.has(lead.email) || suppression.has(`@${domainOf(lead.email)}`) ? 'suppressed'
      : seenEmails.has(lead.email) ? 'duplicate email'
      : seenCompanies.has(companyKey(lead)) ? 'company already in CRM'
      : null;
    if (why) { dropped.push({ ...lead, reason: why }); continue; }
    seenEmails.add(lead.email);
    seenCompanies.add(companyKey(lead));
    kept.push(lead);
  }
  return { kept, dropped };
}
