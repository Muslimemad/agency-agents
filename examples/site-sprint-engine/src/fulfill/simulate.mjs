// Fulfillment smoke test: pushes simulated traffic through the real
// speed-to-lead handlers (DRY RUN, nothing is sent) so the text-back, owner
// alerts and monthly report can be verified end to end before launch.
// Every event it writes is tagged simulated:true.

import { createService } from './speed-to-lead.mjs';

export async function simulate(intake, { eventsFile, month, calls = 30, missedRate = 0.2, forms = 10, seed = 7 }) {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const [y, m] = month.split('-').map(Number);
  let i = 0;
  const at = () => new Date(Date.UTC(y, m - 1, 1 + Math.floor(rand() * 27), 14 + Math.floor(rand() * 8), Math.floor(rand() * 60), i++ % 60));
  const clients = { [intake.clientId]: intake };
  let clock = at();
  const svc = createService({ clients, env: {}, eventsFile, now: () => clock, tag: { simulated: true } });
  const results = { calls: 0, missed: 0, forms: 0, smsToOwner: 0, smsToCustomer: 0 };
  const caller = () => `+1602555${String(1000 + Math.floor(rand() * 8999)).slice(0, 4)}`;

  for (let c = 0; c < calls; c++) {
    clock = at();
    const From = caller();
    const sid = `CA_sim_${c}`;
    await svc.handle('POST', '/twilio/voice', { To: intake.phone, From, CallSid: sid });
    const missed = rand() < missedRate;
    await svc.handle('POST', '/twilio/dial-status', { To: intake.phone, From, CallSid: sid, DialCallStatus: missed ? 'no-answer' : 'completed' });
    results.calls++; if (missed) results.missed++;
  }
  for (let f = 0; f < forms; f++) {
    clock = at();
    const r = await svc.handle('POST', '/lead', { client: intake.clientId, name: `Test Lead ${f + 1}`, phone: caller(), topic: 'Plumbing', sms_consent: 'yes' });
    if (r.status !== 303) throw new Error(`form lead rejected: ${r.status} ${r.body}`);
    results.forms++;
  }
  const owner = `+1${intake.ownerPhone.replace(/\D/g, '').slice(-10)}`;
  for (const msg of svc.sent) { if (msg.to === owner) results.smsToOwner++; else results.smsToCustomer++; }
  return { ...results, sample: svc.sent.slice(0, 3), dryRun: svc.dryRun };
}
