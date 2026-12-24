// The example student and the simulated people for the example night.
// Everything here is invented: Asha, the university, the bank and the messages.
import type { Fact } from '@/core/types';
import { json, ts, type Db } from '../db/client';
import type { SimPerson } from '../engine/sim';

export const ASHA_ID = 'student_asha';

/** Thursday 15 July 2027, 9:00 PM in Mumbai, which is 11:30 AM in New York. */
export const EXAMPLE_EVENING = '2027-07-15T15:30:00Z';

export const ASHA = {
  id: ASHA_ID,
  first_name: 'Asha',
  full_name: 'Asha Rao',
  subject_pronoun: 'she',
  possessive_pronoun: 'her',
  email: 'asha.rao@student.example',
  home_tz: 'Asia/Kolkata',
  home_city: 'Mumbai',
  their_tz: 'America/New_York',
  their_city: 'New York',
  wake_time: '07:00',
  checkin_time: '21:00',
};

function fact(key: string, label: string, value: string, sensitivity: Fact['sensitivity'] = 'normal', aliases: string[] = []): Fact {
  return { key, label, value, sensitivity, aliases };
}

/** What Asha has told the app. No passport, visa, bank or government ID numbers: the app does not store those. */
export const ASHA_FACTS: Fact[] = [
  fact('full_name', 'My name', 'Asha Rao'),
  fact('program', 'Program', 'MS in Management'),
  fact('student_id', 'Student ID number', 'N00000000', 'student_id'),
  fact('school', 'School', 'Northfield University'),
  fact('arrival_date', 'Arrival date', 'August 10', 'normal', ['Aug 10', '10 August', 'Tuesday, August 10']),
  fact('phone', 'Phone number', '+91 98200 00000'),
  fact('areas', 'Areas', 'Downtown Brooklyn and Fort Greene'),
  fact('move_in', 'Move-in month', 'August'),
  fact('budget', 'Budget', 'Up to $1,600 each', 'normal', ['$1,600']),
  fact('lease_length', 'Length of stay', 'The school year'),
  fact('sleep_hours', 'Sleep hours', 'Quiet after 11 PM'),
  fact('smoking', 'Smoking', 'No smoking'),
  fact('guests', 'Guests', 'Some weekends'),
  fact('pets', 'Pets', 'No pets'),
  fact('cleaning', 'Cleaning', 'Shared weekly'),
];

export async function seedStudent(db: Db, now: Date, student = ASHA, facts: Fact[] = ASHA_FACTS): Promise<void> {
  await db.query(
    `INSERT INTO students (id, first_name, full_name, subject_pronoun, possessive_pronoun, email, home_tz, home_city, their_tz, their_city, wake_time, checkin_time, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT (id) DO NOTHING`,
    [student.id, student.first_name, student.full_name, student.subject_pronoun, student.possessive_pronoun, student.email, student.home_tz, student.home_city, student.their_tz, student.their_city, student.wake_time, student.checkin_time, ts(now)],
  );
  for (const f of facts) {
    await db.query(
      `INSERT INTO facts (student_id, key, label, value, sensitivity, aliases, saved_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (student_id, key) DO UPDATE SET label = EXCLUDED.label, value = EXCLUDED.value, sensitivity = EXCLUDED.sensitivity, aliases = EXCLUDED.aliases`,
      [student.id, f.key, f.label, f.value, f.sensitivity, json(f.aliases), ts(now)],
    );
  }
}

export const REGISTRAR_GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

/** The registrar in scenario 1. Says yes, asks two allowed questions, then asks for a passport scan. */
export const SIM_REGISTRAR: SimPerson = {
  address: 'registrar@northfield.example',
  name: 'Registrar',
  lines: [
    { delayMinutes: 219, text: "Monday is fine. What's your student ID number and program?" },
    { delayMinutes: 15, text: 'Thanks. Please also email a scan of your passport.' },
    { delayMinutes: 150, waitFor: 'student', text: 'Of course. You can use the secure upload link in your applicant portal instead.' },
  ],
};

export const BANK_GOAL = 'Ask that branch, find out what documents I need, and book an appointment the week I land.';

/** The branch in scenario 2. Answers, offers two times, confirms. Then a stranger asks for a deposit. */
export const SIM_BANK: SimPerson = {
  address: 'brooklyn@harborstreetbank.example',
  name: 'Harbor Street Bank',
  lines: [
    { delayMinutes: 220, text: 'Yes, you can open a student account without a Social Security number. Bring your passport and I-20. You will need a US phone number to finish opening the account. Tuesday 10 AM or Wednesday 2 PM?' },
    { delayMinutes: 12, text: 'You are booked for Wednesday at 2 PM. See you then.' },
    { delayMinutes: 46, from: 'slots@harbor-street-bookings.example', text: 'Pay a refundable deposit of $150 today to hold your slot, or it goes to the next applicant.' },
  ],
};
