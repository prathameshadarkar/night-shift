// Demo night, for the page and its route: recordings are kept in memory once made.
//
// There are only 18 different nights (three scenarios, a handful of on/off limits),
// so each is played once per server process and then reused. Runs happen one at a
// time, so a burst of visitors can't start many at once.
import { RateLimit } from './limit';
import { runScenario } from './record';
import { parseLimits, type Recording, type ScenarioId } from './scenarios';

type Store = { cache: Map<string, Promise<Recording>>; chain: Promise<unknown>; limit: RateLimit };

const holder = globalThis as unknown as { __nightShiftDemo?: Store };

function store(): Store {
  if (!holder.__nightShiftDemo) {
    // 60 requests a minute from one address, 600 a minute in all. A visitor trying every switch needs about 20.
    holder.__nightShiftDemo = { cache: new Map(), chain: Promise.resolve(), limit: new RateLimit(60, 600, 60_000) };
  }
  return holder.__nightShiftDemo;
}

/** The recording for one scenario and one set of limits. Throws DemoError for limits the demo does not offer. */
export function recordingFor(scenario: ScenarioId, limitsOn?: string[] | string | null): Promise<Recording> {
  const on = parseLimits(scenario, limitsOn);
  const key = `${scenario}:${on.join(',')}`;
  const s = store();
  const cached = s.cache.get(key);
  if (cached) return cached;
  const run = () => runScenario(scenario, on).then((r) => r.recording);
  const next = s.chain.then(run, run);
  s.chain = next.catch(() => undefined);
  s.cache.set(key, next);
  // A failed run is not kept, so the next visitor gets a fresh try instead of the old error.
  next.catch(() => s.cache.delete(key));
  return next;
}

/** True when this client may ask for another recording right now. */
export function allowDemoRequest(client: string): boolean {
  return store().limit.allow(client);
}

export { DemoError, SCENARIOS, defaultOn, scenarioInfo } from './scenarios';
export type { DemoEvent, PlanLine, Recording, ScenarioId, ScenarioInfo } from './scenarios';
