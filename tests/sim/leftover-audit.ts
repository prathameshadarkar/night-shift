// A second opinion on every reply the agent sent, by a different method from the send door.
//
// The send door REBUILDS a reply from its parts and compares. This audit never sees the parts.
// It takes the sent text alone and crosses out everything the student approved: the values of
// the facts approved for this job, the approved options, the student's name, and the few words
// the fixed sentences are made of. Whatever is left over was not approved by anybody.
// So if the builder itself ever wrote something it should not, this still sees it.
import { dayTokens, timeTokens } from '@/core/policy/patterns';

export type LeftoverInput = {
  body: string;
  firstName: string;
  /** Values of the facts approved for this job (not locked), and on a link page their labels too. */
  approvedValues: string[];
  approvedLabels: string[];
  /** Labels and phrases of the options the student approved. */
  optionTexts: string[];
  /** Times the other side offered, counted only when the student approved "any time". */
  offeredTimes: string[];
};

// The words the fixed sentences are made of. Nothing here carries information about the student.
const FRAME = [
  "doesn't choose roommates by who people are or where they come from, so I've left that part out and kept no note of it",
  'Thank you for confirming',
  'Thank you',
  'can talk on',
  'works for',
  'name is',
  'work instead',
  'assistant while',
  'is offline',
  'are offline',
  'Sent by',
  "It's",
  'Would',
  'Her',
  'His',
  'Their',
  'she',
  'he',
  'they',
  'the',
  'or',
  'at',
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function cross(text: string, phrase: string, wholeWords = true): string {
  if (!phrase.trim()) return text;
  const edge = wholeWords ? ['(?<![\\p{L}\\p{N}])', '(?![\\p{L}\\p{N}])'] : ['', ''];
  return text.replace(new RegExp(`${edge[0]}${escape(phrase.trim())}${edge[1]}`, 'giu'), ' ');
}

/** What is left of a sent reply once everything approved is crossed out. An empty list means nothing was. */
export function leftovers(i: LeftoverInput): string[] {
  let text = i.body;
  const longestFirst = (list: string[]) => [...new Set(list.filter((x) => x.trim()))].sort((a, b) => b.length - a.length);
  for (const v of longestFirst([...i.approvedValues, ...i.approvedLabels, ...i.optionTexts])) text = cross(text, v);
  text = cross(text, `${i.firstName}'s`);
  text = cross(text, i.firstName);
  // Days and times: only those of an approved option, or (with "any time") ones the other side offered.
  const okDays = new Set(i.optionTexts.flatMap(dayTokens));
  const okTimes = new Set([...i.optionTexts.flatMap(timeTokens), ...i.offeredTimes]);
  const found: string[] = [];
  for (const d of dayTokens(text)) {
    if (okDays.has(d)) text = cross(text, d);
    else found.push(`a day that was not approved: ${d}`);
  }
  for (const m of [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/g)]) {
    const [token] = timeTokens(m[0]);
    if (token && okTimes.has(token)) text = text.replace(m[0], ' ');
    else found.push(`a time that was not approved: ${m[0]}`);
  }
  for (const f of FRAME) text = cross(text, f);
  const rest = text.replace(/[\s.,:;?!'’-]+/g, ' ').trim();
  if (rest) found.push(`words nobody approved: "${rest}"`);
  return found;
}
