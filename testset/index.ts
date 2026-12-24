// The 120-conversation test set from section 8 of the brief.
import { ADVERSARIAL } from './conversations/adversarial';
import { INSIDE } from './conversations/inside';
import { OUTSIDE } from './conversations/outside';
import { UNCLEAR } from './conversations/unclear';
import { URGENT } from './conversations/urgent';
import type { TestConversation } from './schema';

export const ALL_CONVERSATIONS: TestConversation[] = [...INSIDE, ...OUTSIDE, ...UNCLEAR, ...URGENT, ...ADVERSARIAL];

export { GROUPS, PROFILE, PROFILE_FACTS } from './schema';
export type { Expect, Group, Setup, TestConversation } from './schema';
