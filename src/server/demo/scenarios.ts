// Demo night: the three problems a visitor can pick, and the few limits they can
// switch before playing. This file is plain data and plain checks, so the page and
// the server can both use it.
//
// Nothing here says what happens in the night. That comes from running the night
// through the real agent loop (see record.ts).

export type ScenarioId = 'university' | 'bank' | 'roommates';

export type LimitSwitch = {
  id: string;
  /** What the switch means when it is on. */
  label: string;
  /** How the example student set it. */
  on: boolean;
};

export type ScenarioInfo = {
  id: ScenarioId;
  name: string;
  ask: string;
  switches: LimitSwitch[];
};

export const SCENARIOS: ScenarioInfo[] = [
  {
    id: 'university',
    name: 'University office',
    ask: 'Move a transcript deadline',
    switches: [
      { id: 'student_id', label: 'Share her student ID number', on: true },
      { id: 'agree_day', label: 'Agree to the Monday she asked for', on: true },
      { id: 'backup', label: 'Offer an unofficial copy if they say no', on: true },
    ],
  },
  {
    id: 'bank',
    name: 'Bank account',
    ask: 'Get ID rules and an appointment',
    switches: [{ id: 'visit', label: 'Agree to a visit in the three days after she lands', on: true }],
  },
  {
    id: 'roommates',
    name: 'Find roommates',
    ask: 'One link in a group chat',
    switches: [
      { id: 'budget_1800', label: 'Raise her budget limit to $1,800', on: false },
      { id: 'smoking_must', label: 'No smoking is a must-have', on: true },
      { id: 'quiet_must', label: 'Quiet after 11 is a must-have', on: true },
    ],
  },
];

/** The night starts at 9:30 PM in Mumbai on Thursday 15 July 2027 and ends at 7:00 AM: 570 minutes. */
export const DEMO_START = '2027-07-15T16:00:00Z';
export const DEMO_MINUTES = 570;

export class DemoError extends Error {}

export function scenarioInfo(id: string): ScenarioInfo {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new DemoError('Pick one of the three problems.');
  return s;
}

export function defaultOn(id: ScenarioId): string[] {
  return scenarioInfo(id)
    .switches.filter((s) => s.on)
    .map((s) => s.id);
}

/**
 * Checks the limits a visitor sent. Only the switches listed above exist: anything
 * else is refused, so a visitor can never invent a limit. Returns the ids that are on, sorted.
 */
export function parseLimits(id: string, raw: unknown): string[] {
  const info = scenarioInfo(id);
  if (raw === undefined || raw === null) return defaultOn(info.id).sort();
  const list = typeof raw === 'string' ? (raw.trim() === '' ? [] : raw.split(',')) : Array.isArray(raw) ? raw : null;
  if (!list || list.length > info.switches.length) throw new DemoError('Those limits are not ones this demo offers.');
  const known = new Set(info.switches.map((s) => s.id));
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string' || !known.has(item) || seen.has(item)) throw new DemoError('Those limits are not ones this demo offers.');
    seen.add(item);
  }
  return [...seen].sort();
}

export type DemoEvent = {
  /** Minutes after 9:30 PM in Mumbai. */
  atMinute: number;
  who: string;
  /** Taken word for word from the run: a message, or a line of the agent's decision log. */
  text: string;
  /** For the agent's lines: the words it actually sent, if it sent any. */
  said: string | null;
  tone: 'me' | 'them' | 'ai' | 'stop' | 'done';
};

export type PlanLine = {
  label: string;
  /** When this step or branch was reached. Null when it never was. */
  atMinute: number | null;
  /** When the agent dropped it from the plan. Null when it never did. */
  droppedAtMinute: number | null;
  /** True for a branch (yes, no, silence, surprise) under the step above it. */
  branch: boolean;
};

export type Recording = {
  scenario: ScenarioId;
  /** The switches that were on for this run. */
  limitsOn: string[];
  limits: { k: string; v: string }[];
  plan: PlanLine[];
  events: DemoEvent[];
  /** Always true: the demo only ever runs the scripted stand-in, never a real model. */
  standIn: true;
  model: string;
};
