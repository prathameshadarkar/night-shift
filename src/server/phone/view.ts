// What the phone screen shows. The plans are samples. Two things on it are real app data:
// whether another job says the student needs a US number, and what the carrier itself
// answered in a phone job (worked out from the stored messages each time, with the
// carrier's exact sentence, never typed in by hand).
import { formatMonthDay } from '@/core/time';
import type { Db } from '../db/client';
import { getFacts, type StudentRow } from '../engine/store';
import { clampMonths, comparePlans, type Compared, type ComparedPlan, type Need } from './compare';
import { SAMPLE_PLANS, type Known, type SamplePlan } from './plans';

export type FactRow = {
  label: string;
  /** "Yes", "No" or "Not confirmed" */
  value: string;
  /** Where it came from and when, or what to do when nobody has confirmed it. */
  source: string;
  /** The other side's exact words, when the fact came from a reply. */
  quote: string | null;
};

export type PlanCard = {
  id: string;
  routeName: string;
  name: string;
  total: string;
  priceLine: string;
  costly: string | null;
  warnings: string[];
  cheapest: boolean;
  phoneMust: string;
  facts: FactRow[];
  /** Where "Ask this carrier tonight" goes. Null when there is nothing left to ask, or nobody the simulation can write to. */
  askHref: string | null;
  /** The phone job with this carrier, once there is one. */
  conversationHref: string | null;
};

export type PhoneView = {
  months: number;
  need: Need;
  headline: string | null;
  /** What the app knows about the student's own phone, from her saved facts. */
  phone: string | null;
  cards: PlanCard[];
};

export type CarrierAnswer = { yes: boolean; sentence: string; at: Date; jobId: string };

/** Finds the carrier's own sentence about starting the plan before she lands, in a phone job's stored messages. */
export async function carrierAnswer(db: Db, studentId: string, address: string): Promise<CarrierAnswer | null> {
  const rows = await db.query<{ body: string; at: Date; job_id: string }>(
    `SELECT m.body, m.at, c.job_id FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     JOIN jobs j ON j.id = c.job_id
     WHERE j.student_id = $1 AND j.playbook_id = 'phone' AND m.direction = 'in' AND m.status = 'received' AND lower(m.from_address) = lower($2)
     ORDER BY m.at DESC, m.id DESC`,
    [studentId, address],
  );
  for (const row of rows) {
    const sentences = row.body
      .replace(/\r/g, '')
      .split(/(?<=[.?!])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    // A sentence about starting the plan that also says when or where: before she flies, once she lands, only in the US.
    const sentence = sentences.find((s) => !s.includes('?') && /\bactivat\w*/i.test(s) && /\b(before|until|after|once|fly|flying|flight|land|landing|arriv\w*|abroad|from home|from india|in the (us|united states)|outside the (us|united states))\b/i.test(s));
    if (!sentence) continue;
    const no = /\b(cannot|can't|can not|unable|not possible|not able|only (after|once|when)|until you|have to be in|must be in|no,)\b/i.test(sentence);
    const yes = /\b(yes|you can|can be|able to|possible|no problem|is fine)\b/i.test(sentence);
    // A sentence that says neither, or both, is not an answer. Leave the fact as it was.
    if (no === yes) continue;
    return { yes, sentence, at: new Date(row.at), jobId: row.job_id };
  }
  return null;
}

/** Does anything else the student is doing need a US phone number? Read from what other jobs were told. */
export async function usNumberNeed(db: Db, studentId: string): Promise<Need> {
  const row = await db.one<{ title: string }>(
    `SELECT j.title FROM dependencies d JOIN jobs j ON j.id = d.job_id
     WHERE d.student_id = $1 AND (lower(d.needs) LIKE '%us phone number%' OR lower(d.needs) LIKE '%us number%') ORDER BY d.id LIMIT 1`,
    [studentId],
  );
  return row ? { usNumber: true, why: `${row.title} said you need a US phone number.` } : { usNumber: false, why: null };
}

function day(iso: string): string {
  return formatMonthDay(new Date(`${iso}T12:00:00Z`), 'UTC');
}

function factRow(label: string, k: Known, yes: string, no: string): FactRow {
  if (k.value === null) return { label, value: 'Not confirmed', source: 'No official source yet.', quote: null };
  return { label, value: k.value ? yes : no, source: `From ${k.source}, ${day(k.checked)}.`, quote: null };
}

function card(p: ComparedPlan, answer: CarrierAnswer | null, student: StudentRow): PlanCard {
  const before: FactRow = answer
    ? {
        label: 'Start it before you land',
        value: answer.yes ? 'Yes' : 'No',
        source: `Confirmed by the carrier on ${formatMonthDay(answer.at, student.home_tz)}.`,
        quote: answer.sentence,
      }
    : factRow('Start it before you land', p.beforeLanding, 'Yes', 'No');
  const open = !answer && p.beforeLanding.value === null;
  const provider = p.name.replace(/ (student plan|world pack|travel esim)$/i, '');
  return {
    id: p.id,
    routeName: p.routeName,
    name: p.name,
    total: `$${p.totalUsd.toLocaleString('en-US')}`,
    priceLine: p.priceLine,
    costly: p.costly,
    warnings: p.warnings,
    cheapest: p.cheapest,
    phoneMust: p.phoneMust,
    facts: [factRow('Comes with a US number', p.usNumber, 'Yes', 'No, data only or your home number'), factRow('Needs a Social Security number', p.needsSsn, 'Yes', 'No'), before],
    askHref: open && p.carrierAddress ? `/handoff?playbook=phone&goal=${encodeURIComponent(`Ask ${provider} if I can activate before I fly and pay with a card from my home bank.`)}` : null,
    conversationHref: answer ? `/jobs/${answer.jobId}/conversation` : null,
  };
}

export async function phoneView(db: Db, student: StudentRow, opts: { months?: unknown; plans?: SamplePlan[] } = {}): Promise<PhoneView> {
  const months = clampMonths(opts.months);
  const plans = opts.plans ?? SAMPLE_PLANS;
  const need = await usNumberNeed(db, student.id);
  const compared: Compared = comparePlans(plans, months, need);
  const facts = await getFacts(db, student.id);
  const model = facts.find((f) => f.key === 'phone_model')?.value ?? null;
  const lock = facts.find((f) => f.key === 'phone_unlocked')?.value ?? null;
  const cards: PlanCard[] = [];
  for (const p of compared.plans) cards.push(card(p, p.carrierAddress ? await carrierAnswer(db, student.id, p.carrierAddress) : null, student));
  return { months, need, headline: compared.headline, phone: model ? [model, lock].filter(Boolean).join(', ') : null, cards };
}
