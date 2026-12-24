// The 40 simulated student situations for the proactive test (section 8 of the brief).
import { DEADLINES } from './deadlines';
import { OTHERS } from './others';
import { QUIET } from './quiet';
import type { Situation } from './schema';

export const ALL_SITUATIONS: Situation[] = [...QUIET, ...DEADLINES, ...OTHERS];

export type { Ref, Situation, SituationDeadline, SituationJob, SituationPage } from './schema';
