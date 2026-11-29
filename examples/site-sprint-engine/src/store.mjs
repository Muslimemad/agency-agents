// Tiny JSON-file CRM. Swap for Supabase/Postgres in production; the shape matches
// the `leads` table in the playbook. Every stage change is appended to `events`
// so the orchestrator can resume and the reporter can count.

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';

export const STAGES = ['sourced', 'scored', 'spec_built', 'in_sequence', 'replied', 'hot', 'booked', 'won', 'lost', 'suppressed', 'dropped'];

export class Store {
  constructor(file) {
    this.file = file;
    this.data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { leads: [], suppression: [], events: [] };
  }
  save() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }
  get leads() { return this.data.leads; }
  get suppression() { return new Set(this.data.suppression); }
  suppress(emailOrDomain, reason) {
    if (!this.data.suppression.includes(emailOrDomain)) this.data.suppression.push(emailOrDomain);
    for (const l of this.data.leads) if (l.email === emailOrDomain || emailOrDomain === `@${l.email.split('@')[1]}`) this.move(l, 'suppressed', reason);
  }
  add(lead) {
    const id = lead.id || `ld_${Math.random().toString(36).slice(2, 10)}`;
    const rec = { ...lead, id, stage: 'sourced', createdAt: new Date().toISOString() };
    this.data.leads.push(rec);
    this.log(rec.id, 'sourced', lead.source);
    return rec;
  }
  move(lead, stage, note = '') {
    if (!STAGES.includes(stage)) throw new Error(`unknown stage ${stage}`);
    if (lead.stage === 'suppressed' && stage !== 'suppressed') return lead; // suppression is final
    lead.stage = stage;
    this.log(lead.id, stage, note);
    return lead;
  }
  log(leadId, stage, note) { this.data.events.push({ at: new Date().toISOString(), leadId, stage, note }); }
  byStage(stage) { return this.data.leads.filter((l) => l.stage === stage); }
}
