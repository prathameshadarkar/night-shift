// Picks the model. With no key in NIGHT_SHIFT_API_KEY the scripted stand-in is used,
// and the app says clearly that the AI itself has not been tested.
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
