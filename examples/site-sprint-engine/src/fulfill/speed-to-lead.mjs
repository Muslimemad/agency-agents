// Speed-to-lead + missed-call text-back service (one process serves all clients).
//
//   POST /lead                 site quote form -> instant SMS to the owner, 303 to /thanks.html
//   POST /twilio/voice         incoming call on the tracking number -> forward to the owner
//   POST /twilio/dial-status   forward leg finished -> if missed, text the caller back
//
// Twilio is called over its REST API. With no TWILIO_* credentials set it runs
// in DRY RUN: nothing is sent, every would-be SMS is logged. Every event is
// appended to data/events.jsonl, which the monthly report reads.
//
// Texts go only to people who called the business or ticked the consent box,
// from an A2P 10DLC-registered number. Register before going live.

import http from 'node:http';
import crypto from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.mjs';

const E164 = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `+1${d}` : null; };
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function loadClients(file = path.join(ROOT, 'data/clients.json')) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

/** Twilio request validation: HMAC-SHA1 over URL + sorted POST params, base64. */
export function twilioSignature(authToken, url, params) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

export function createService({ clients, env = process.env, eventsFile = path.join(ROOT, 'data/events.jsonl'), fetchImpl = fetch, now = () => new Date(), tag = {} } = {}) {
  const dryRun = !(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN);
  const sent = [];
  const log = (evt) => {
    mkdirSync(path.dirname(eventsFile), { recursive: true });
    appendFileSync(eventsFile, JSON.stringify({ at: now().toISOString(), ...tag, ...evt }) + '\n');
  };
  const byTrackingNumber = (num) => Object.values(clients).find((c) => E164(c.phone) === E164(num));

  async function sms(from, to, body) {
    const msg = { from: E164(from), to: E164(to), body };
    sent.push(msg);
    if (dryRun || !msg.to || !msg.from) return { dryRun: true, ...msg };
    const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: msg.from, To: msg.to, Body: body }),
    });
    if (!res.ok) throw new Error(`twilio ${res.status}: ${await res.text()}`);
    return res.json();
  }

  async function handle(method, urlPath, params, headers = {}) {
    if (method !== 'POST') return { status: 405, body: 'POST only' };

    if (urlPath.startsWith('/twilio/') && !dryRun) {
      const publicUrl = `${env.PUBLIC_BASE_URL || ''}${urlPath}`;
      if (headers['x-twilio-signature'] !== twilioSignature(env.TWILIO_AUTH_TOKEN, publicUrl, params)) return { status: 403, body: 'bad signature' };
    }

    if (urlPath === '/lead') {
      const client = clients[params.client];
      if (!client) return { status: 400, body: 'unknown client' };
      if (!params.name || !E164(params.phone)) return { status: 422, body: 'name and a valid US phone are required' };
      const consent = params.sms_consent === 'yes';
      log({ type: 'form_lead', client: client.clientId, topic: params.topic, consent });
      await sms(client.phone, client.ownerPhone, `New ${client.company} lead: ${params.name}, ${params.phone}. ${params.topic || ''}${params.message ? ` - "${String(params.message).slice(0, 200)}"` : ''}. Call them back now.`);
      if (consent) await sms(client.phone, params.phone, `Thanks ${params.name.split(' ')[0]}, this is ${client.company}. We got your request and will call you shortly. Reply STOP to opt out.`);
      return { status: 303, headers: { location: `${client.siteBase || ''}/thanks.html` }, body: '' };
    }

    if (urlPath === '/twilio/voice') {
      const client = byTrackingNumber(params.To);
      if (!client) return { status: 200, type: 'text/xml', body: '<Response><Say>Sorry, this number is not in service.</Say></Response>' };
      log({ type: 'call', client: client.clientId, callSid: params.CallSid });
      const recording = client.recordCalls ? ' record="record-from-answer"' : '';
      return { status: 200, type: 'text/xml', body: `<Response>${client.recordCalls ? '<Say>This call may be recorded.</Say>' : ''}<Dial timeout="20" action="/twilio/dial-status" callerId="${xml(E164(params.From) || E164(client.phone))}"${recording}>${xml(E164(client.ownerPhone))}</Dial></Response>` };
    }

    if (urlPath === '/twilio/dial-status') {
      const client = byTrackingNumber(params.To);
      const missed = ['no-answer', 'busy', 'failed'].includes(params.DialCallStatus);
      if (client && missed && E164(params.From)) {
        log({ type: 'missed_call', client: client.clientId, callSid: params.CallSid });
        await sms(client.phone, params.From, `Sorry we missed you! This is ${client.company}. What can we help with? Reply here and we'll get right back to you. Reply STOP to opt out.`);
        await sms(client.phone, client.ownerPhone, `Missed call from ${params.From}. We texted them back. Call them when you can.`);
        log({ type: 'missed_call_texted', client: client.clientId, callSid: params.CallSid });
      } else if (client) log({ type: 'call_answered', client: client.clientId, callSid: params.CallSid });
      return { status: 200, type: 'text/xml', body: '<Response/>' };
    }
    return { status: 404, body: 'not found' };
  }

  const server = http.createServer(async (req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 64_000) req.destroy(); });
    req.on('end', async () => {
      try {
        const params = Object.fromEntries(new URLSearchParams(raw));
        const out = await handle(req.method, new URL(req.url, 'http://x').pathname, params, req.headers);
        res.writeHead(out.status, { 'content-type': out.type || 'text/plain', ...(out.headers || {}) });
        res.end(out.body);
      } catch (err) {
        log({ type: 'error', path: req.url, error: String(err.message || err) });
        res.writeHead(500); res.end('error');
      }
    });
  });
  return { handle, server, sent, dryRun };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const svc = createService({ clients: loadClients() });
  const port = +process.env.PORT || 8787;
  svc.server.listen(port, () => console.log(`speed-to-lead on :${port} ${svc.dryRun ? '(DRY RUN: no Twilio credentials, nothing is sent)' : '(LIVE)'}`));
}
