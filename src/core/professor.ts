// The professor rule: the student writes the first email herself.
//
// This file helps her without writing for her. It reads HER draft and points at
// lines that are generic, and at claims that nothing in her saved facts backs up.
// It says why. It never proposes replacement text, and nothing here can change
// a word of what she wrote. Plain code, no AI.

export type DraftFlag = {
  /** The sentence from her draft, word for word. */
  sentence: string;
  kind: 'generic' | 'unsupported';
  /** Why it was pointed at. Never a rewrite. */
  why: string;
};

const GENERIC: { re: RegExp; why: string }[] = [
  { re: /\bto whom it may concern\b|\bdear sir(\s*\/\s*| or )madam\b|\brespected (sir|madam)\b/i, why: 'This greeting could be sent to anyone.' },
  { re: /\bi am writing to (express|inquire|enquire|apply|ask|request)\b|\bi hope this (email|message|mail) finds you well\b/i, why: "This opening could be in anyone's email." },
  { re: /\b(passion|passionate) (for|about)\b|\bdeeply interested\b|\b(keen|great|strong) interest\b|\balways been (interested|fascinated|passionate)\b/i, why: 'It says you care without showing anything you did.' },
  { re: /\b(hard-?working|dedicated|highly motivated|self-motivated|detail-oriented|quick learner|fast learner|team player)\b/i, why: 'These words fit everyone who applies. They are not something you did.' },
  { re: /\b(esteemed|prestigious|renowned|world-class|reputed|distinguished)\b/i, why: 'Praise like this reads as a template.' },
  { re: /\b(great|perfect|ideal|excellent|strong|good) (fit|candidate|match)\b|\bi (believe|am confident|am sure) (that )?i (would|will|can)\b/i, why: 'It states a conclusion the professor will want to reach alone.' },
  { re: /\bany (position|role|opportunity|opening|vacancy)\b|\bwhatever (is|you have) available\b|\bany of your courses\b/i, why: 'It does not say which course or role you mean.' },
  { re: /\b(valuable|significant|meaningful) (contribution|asset|addition)\b|\bcontribute (greatly|significantly|meaningfully)\b/i, why: 'It promises value without saying what you would do.' },
  { re: /\bthank you for your (time and )?consideration\b|\blook(ing)? forward to hearing from you\b/i, why: "This closing could be in anyone's email." },
];

/** A sentence that says the student did, knows or achieved something. */
const CLAIM_RE =
  /\b(i (have|had|'ve)\s+(?:\w+\s+){0,4}(experience|taught|tutored|graded|led|worked|completed|studied|published|built|won|ranked|scored|served|assisted|mentored)|i (taught|tutored|graded|led|ran|mentored|published|built|won|topped|ranked|scored|completed|worked|served|assisted|was a|was the)\b|i am (proficient|fluent|skilled|experienced|an expert|certified|well versed)|my (gpa|cgpa|grade|grades|score|rank|ranking) (is|was|are|were)|\d+(\.\d+)?\s*(years?|semesters?|months?|students|gpa|cgpa|%|percent))/i;

const STOP = new Set([
  'about', 'after', 'also', 'been', 'before', 'being', 'both', 'could', 'during', 'each', 'experience', 'from', 'have', 'having', 'into', 'just', 'last', 'like', 'many', 'more', 'most', 'much',
  'over', 'professor', 'really', 'several', 'since', 'some', 'such', 'than', 'that', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'three', 'through', 'very', 'well',
  'were', 'what', 'when', 'where', 'which', 'while', 'with', 'would', 'year', 'years', 'your', 'semester', 'semesters', 'student', 'students', 'course', 'courses', 'class', 'classes',
]);

function sentencesOf(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'-]{3,}/g) ?? []).map((w) => w.replace(/('s|s|ed|ing)$/, '')).filter((w) => w.length >= 3 && !STOP.has(w));
}

/** True when at least two of the sentence's own words (or its only one) also appear in a saved fact. */
function backedBy(sentence: string, facts: { value: string }[]): boolean {
  const mine = [...new Set(words(sentence).filter((w) => !STOP.has(w)))];
  if (mine.length === 0) return false;
  return facts.some((f) => {
    const theirs = new Set(words(f.value));
    const shared = mine.filter((w) => theirs.has(w)).length;
    return shared >= Math.min(2, mine.length);
  });
}

/**
 * Reads the student's own draft and returns the lines worth a second look.
 * The draft itself is never changed and no wording is suggested.
 */
export function reviewDraft(draft: string, facts: { value: string }[]): DraftFlag[] {
  const flags: DraftFlag[] = [];
  for (const sentence of sentencesOf(draft)) {
    const generic = GENERIC.find((g) => g.re.test(sentence));
    if (generic) {
      flags.push({ sentence, kind: 'generic', why: generic.why });
      continue;
    }
    if (CLAIM_RE.test(sentence) && !backedBy(sentence, facts)) {
      flags.push({ sentence, kind: 'unsupported', why: "Nothing in your saved facts backs this up, so I can't stand behind it if they ask." });
    }
  }
  return flags;
}
