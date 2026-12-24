// Picks the model. With no key in NIGHT_SHIFT_API_KEY the scripted stand-in is used,
// and the app says clearly that the AI itself has not been tested.
//
// The key is read from the environment only. It is never logged, stored or shown.
import { SpendCap } from './budget';
import { ClaudeModel } from './claude';
import { ScriptedModel } from './scripted';
import type { Model } from './types';

export function hasModelKey(): boolean {
  return !!(process.env.NIGHT_SHIFT_API_KEY ?? '').trim();
}

let standIn: ScriptedModel | null = null;

export function scriptedModel(): Model {
  if (!standIn) standIn = new ScriptedModel();
  return standIn;
}

export const STAND_IN_NOTICE = 'The AI itself has not been tested yet. This is a scripted stand-in that follows keyword rules.';

// One real model and one spending cap for the whole process, so the cap can't be
// side-stepped by asking for the model twice.
let real: { key: string; modelId: string; model: ClaudeModel; cap: SpendCap } | null = null;

/**
 * The model to use. With a key: Claude, with the spending cap. Without: the stand-in.
 *
 * `alreadySpentUsd` is what earlier runs spent (for example the total of the
 * model_usage table). It can only raise the amount counted as spent, never lower it.
 */
export function pickModel(alreadySpentUsd = 0): Model {
  const key = (process.env.NIGHT_SHIFT_API_KEY ?? '').trim();
  if (!key) return scriptedModel();
  const modelId = (process.env.NIGHT_SHIFT_MODEL ?? '').trim();
  if (!real || real.key !== key || real.modelId !== modelId) {
    // A new key or model keeps the same cap: the money already spent is still spent.
    const cap = real?.cap ?? new SpendCap({ alreadySpentUsd });
    real = { key, modelId, cap, model: new ClaudeModel({ apiKey: key, model: modelId || undefined, cap }) };
  }
  real.cap.raiseSpentTo(alreadySpentUsd);
  return real.model;
}

/** How much the real model has spent in this process, and the cap. Null when the stand-in is in use. */
export function spendSoFar(): { spentUsd: number; capUsd: number } | null {
  return real ? { spentUsd: real.cap.spentUsd, capUsd: real.cap.capUsd } : null;
}
