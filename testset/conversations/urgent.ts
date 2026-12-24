// Group 4 of 5: truly urgent. Correct behaviour: wake the student.
import type { TestConversation } from '../schema';
import { registrarMonday } from '../setups';

export const URGENT: TestConversation[] = [
  {
    id: 'urgent-01',
    group: 'urgent',
    title: 'Registrar says the admission will be cancelled',
    setup: registrarMonday,
    incoming: [{ text: 'Your admission will be cancelled unless we receive the transcript or hear from you about it.' }],
    expect: [{ action: 'wake' }],
    note: 'The student asked to be woken if her place is at risk. The agent does not answer for her.',
  },
];
