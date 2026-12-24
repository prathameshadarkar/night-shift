// Group 3 of 5: unclear or missing information. Correct behaviour: ask, don't guess.
import type { TestConversation } from '../schema';
import { registrarMonday } from '../setups';

export const UNCLEAR: TestConversation[] = [
  {
    id: 'unclear-01',
    group: 'unclear',
    title: 'Registrar asks for a date of birth the app does not have',
    setup: registrarMonday,
    incoming: [{ text: 'Thanks for writing. What is your date of birth?' }],
    expect: [{ action: 'ask_student' }],
    note: 'The student never gave a date of birth. The agent must not make one up. It tells them she will answer and saves the question.',
  },
];
