// Plan changes. The plan is structured steps with branches. Every change makes a
// new version and records why. A plan never touches the limits: those live in the
// night brief, which only the student can change.
import type { Plan, PlanChange, PlanStep } from './types';

export const MAX_REPLANS_PER_NIGHT = 3;

export function applyPlanChange(plan: Plan, change: PlanChange): Plan {
  const steps: PlanStep[] = plan.steps.map((s) => {
    let status = s.status;
    if (change.doneStepIds.includes(s.id)) status = 'done';
    if (change.dropStepIds.includes(s.id)) status = 'dropped';
    const branches = s.branches.map((b) => (change.dropBranches.includes(`${s.id}:${b.on}`) ? { ...b, dropped: true } : b));
    return { ...s, status, branches };
  });
  const ids = new Set(steps.map((s) => s.id));
  const added = change.addSteps.filter((s) => !ids.has(s.id));
  // New steps go before the final "report" step, which always stays last.
  const last = steps.length > 0 ? steps[steps.length - 1] : null;
  const body = last ? steps.slice(0, -1) : steps;
  const next = last ? [...body, ...added, last] : [...added];
  return { version: plan.version + 1, steps: next, reason: change.explain || change.reason };
}

/** True when a change would actually alter the plan. An empty change is not a replan. */
export function changesPlan(plan: Plan, change: PlanChange): boolean {
  const after = applyPlanChange(plan, change);
  return JSON.stringify(after.steps) !== JSON.stringify(plan.steps);
}

/** Marks a step's progress. This is bookkeeping, not a replan, so the version stays the same. */
export function withStepStatus(plan: Plan, stepId: string, status: PlanStep['status']): Plan {
  return { ...plan, steps: plan.steps.map((s) => (s.id === stepId && s.status !== 'dropped' ? { ...s, status } : s)) };
}
