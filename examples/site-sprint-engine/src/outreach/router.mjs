// AI reply router. Deterministic rules handle the unambiguous replies (opt-outs
// must never depend on a model call); Claude classifies the rest with
// structured output. Below the confidence threshold, a human gets it.

import { readFileSync } from 'node:fs';
import { ROOT } from '../config.mjs';
import path from 'node:path';

export const CLASSES = ['interested', 'question', 'objection', 'not_now', 'unsubscribe', 'wrong_person', 'out_of_office', 'needs_human'];

export const ACTIONS = {
  interested: 'send claim + booking links, mark HOT, notify owner',
  question: 'answer from FAQ, re-offer claim + booking links',
  objection: 'one reply from the objection library, re-offer',
  not_now: 'stop sequence, enroll 90-day nurture',
  unsubscribe: 'suppress everywhere within 1 minute, no reply',
  wrong_person: 'ask once for the owner email',
  out_of_office: 'pause until return date',
  needs_human: 'route to a human, never auto-reply',
};

const RULES = [
  ['unsubscribe', /^\s*(no|nope|stop|unsubscribe|remove( me)?|take me off|not interested)\b[\s.!]*$|\b(unsubscribe|remove me|stop emailing|do not (contact|email)|take me off)\b/i],
  ['needs_human', /\b(lawyer|attorney|legal action|sue|harass|report you|spam complaint|ftc|cease)\b/i],
  ['out_of_office', /\b(out of (the )?office|ooo|on vacation|away until|auto-?reply|limited access to email)\b/i],
  ['not_now', /^\s*later\b|\b(not right now|maybe (later|next (month|year|season))|busy season|check back|reach out (in|next))\b/i],
  ['wrong_person', /\b(wrong person|not the owner|no longer (with|work)|left the company|talk to (my|the) (boss|owner))\b/i],
];

export function ruleClassify(text) {
  for (const [cls, re] of RULES) if (re.test(text)) return { class: cls, confidence: 1, via: 'rule' };
  return null;
}

const SCHEMA = {
  type: 'object',
  properties: {
    class: { type: 'string', enum: CLASSES },
    confidence: { type: 'number' },
    objection_type: { type: 'string', enum: ['referrals_only', 'has_web_guy', 'burned_before', 'too_busy', 'uses_angi', 'too_expensive', 'other', 'none'] },
    reply_draft: { type: 'string' },
  },
  required: ['class', 'confidence', 'objection_type', 'reply_draft'],
  additionalProperties: false,
};

function systemPrompt() {
  const playbook = readFileSync(path.join(ROOT, 'src/outreach/router-kb.md'), 'utf8');
  return `You triage replies to cold emails from Site Sprint, a web agency that pre-builds a website for US home-service contractors (roofing, HVAC, plumbing, electrical) and sells the Booked-Jobs Website System.

Classify the contractor's reply into exactly one class and draft the reply our system should send.
- interested: wants it, asks how to start, asks to talk.
- question: asks about price, contract, how it works, whether it is legit.
- objection: pushes back (referrals only, has a web guy, burned before, too busy, uses Angi/HomeAdvisor, too expensive).
- not_now, unsubscribe, wrong_person, out_of_office: as named.
- needs_human: anger, threats, legal language, anything sensitive, or anything you are unsure about.
Any wish to stop hearing from us is unsubscribe, even if polite. For unsubscribe, out_of_office and needs_human, reply_draft is "".
Drafts: plain text, under 70 words, friendly and direct, no hype, no claims beyond the knowledge base below, never promise rankings. Sign off with {{sender_first_name}}. Include {{claim_url}} and {{booking_url}} when re-offering.
confidence is your probability (0-1) that the class is right.

Knowledge base:
${playbook}`;
}

/**
 * @param {string} text reply body (quoted history stripped by caller)
 * @param {object} opts { client?: Anthropic, model, threshold }
 */
export async function classifyReply(text, { client, model = 'claude-opus-5-5', threshold = 0.8 } = {}) {
  const rule = ruleClassify(text);
  if (rule) return { ...rule, action: ACTIONS[rule.class], reply_draft: '' };
  if (!client) return { class: 'needs_human', confidence: 0, via: 'no-model', action: ACTIONS.needs_human, reply_draft: '' };

  const res = await client.beta.messages.create({
    model,
    max_tokens: 2048,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: systemPrompt(),
    messages: [{ role: 'user', content: `<reply>\n${text}\n</reply>` }],
  });
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') {
    return { class: 'needs_human', confidence: 0, via: `model:${res.stop_reason}`, action: ACTIONS.needs_human, reply_draft: '' };
  }
  const textBlock = res.content.find((b) => b.type === 'text');
  let out;
  try { out = JSON.parse(textBlock?.text ?? ''); } catch { out = null; }
  if (!out || !CLASSES.includes(out.class)) return { class: 'needs_human', confidence: 0, via: 'model:unparseable', action: ACTIONS.needs_human, reply_draft: '' };
  const routed = out.confidence >= threshold ? out.class : 'needs_human';
  return { ...out, class: routed, modelClass: out.class, via: 'model', action: ACTIONS[routed], reply_draft: routed === out.class ? out.reply_draft : '' };
}

export async function makeClient() {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return new Anthropic();
}
