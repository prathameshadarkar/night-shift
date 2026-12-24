// Compares one person's answers with what the student asked for. Plain code, no AI.
//
// The input is answers only. There is no name, no picture and no free text in it,
// so two people who give the same answers always get the same result.
// The output is plain words. There are no scores and no ranking.

export type Weight = 'must' | 'nice' | 'dont_mind';

/** One fixed question, as far as comparing needs to know it. */
export type QuestionSpec = {
  id: string;
  /** The short name of the row: "Budget". */
  short: string;
  /** "amount": each option stands for a number and the student sets the highest. "choice": the student says which answers are fine. */
  kind: 'choice' | 'amount';
  options: { id: string; label: string; amount?: number; shown?: string; differs?: string }[];
};

/** What the student wants for one question, and how much it matters. */
export type Preference = {
  questionId: string;
  weight: Weight;
  /** In the student's words: "up to $1,600". */
  label: string;
  /** Option ids that are fine (for "choice" questions). */
  accept: string[];
  /** The highest amount that is fine (for "amount" questions). */
  max?: number | null;
};

/** Question id to option id. Nothing else about the person. */
export type Answers = Readonly<Record<string, string>>;

export type CompareInput = { answers: Answers; preferences: readonly Preference[]; questions: readonly QuestionSpec[] };

export type ComparedRow = {
  questionId: string;
  short: string;
  /** The answer as shown: "$1,500", "August 12". */
  shown: string;
  weight: Weight;
  fits: boolean;
  /** When it does not fit, what to say: "$1,800, over your limit by $200". */
  note: string | null;
};

export type Miss = {
  questionId: string;
  short: string;
  /** For the person's own card: "$1,800, over your limit by $200". */
  text: string;
  /** As the end of a sentence about the person: "Smokes", "Is $200 over your limit". */
  differs: string;
};

export type Comparison = {
  /** True when every question has a valid answer. */
  complete: boolean;
  mustHaves: number;
  mustHavesMet: number;
  /** "Fits all four", "Fits three of four". */
  headline: string;
  rows: ComparedRow[];
  /** Must-haves that are not met, in question order. */
  misses: Miss[];
  /** Nice-to-haves that differ, in question order: "Has guests most weekends". */
  differences: string[];
};

const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

export function numberWord(n: number): string {
  return WORDS[n] ?? String(n);
}

function amountText(prefix: string, n: number): string {
  return `${prefix}${Math.round(n).toLocaleString('en-US')}`;
}

function headline(met: number, total: number): string {
  if (total === 0) return 'No must-haves to check';
  if (met === total) return total === 1 ? 'Fits your must-have' : total === 2 ? 'Fits both' : `Fits all ${numberWord(total)}`;
  if (met === 0) return total === 1 ? "Doesn't fit your must-have" : `Fits none of ${numberWord(total)}`;
  return `Fits ${numberWord(met)} of ${numberWord(total)}`;
}

export function compareAnswers(input: CompareInput): Comparison {
  const rows: ComparedRow[] = [];
  const misses: Miss[] = [];
  const differences: string[] = [];
  let complete = true;
  let mustHaves = 0;
  let mustHavesMet = 0;

  for (const q of input.questions) {
    const pref = input.preferences.find((p) => p.questionId === q.id);
    const weight: Weight = pref?.weight ?? 'dont_mind';
    if (weight === 'must') mustHaves += 1;
    const option = q.options.find((o) => o.id === input.answers[q.id]);
    if (!option) {
      complete = false;
      continue;
    }
    const shown = option.shown ?? option.label;
    let fits = true;
    let note: string | null = null;
    let differs = option.differs ?? `${q.short}: ${option.label}`;

    if (pref && weight !== 'dont_mind') {
      if (q.kind === 'amount') {
        const amount = option.amount;
        const max = pref.max;
        if (typeof amount === 'number' && typeof max === 'number' && amount > max) {
          fits = false;
          // Keep the currency sign the option itself is shown with.
          const prefix = /^[^\d]*/.exec(shown)?.[0] ?? '';
          const over = amountText(prefix, amount - max);
          note = `${shown}, over your limit by ${over}`;
          differs = `Is ${over} over your limit`;
        }
      } else if (!pref.accept.includes(option.id)) {
        fits = false;
        note = differs;
      }
    }

    rows.push({ questionId: q.id, short: q.short, shown, weight, fits, note });
    if (weight === 'must') {
      if (fits) mustHavesMet += 1;
      else misses.push({ questionId: q.id, short: q.short, text: note ?? differs, differs });
    } else if (weight === 'nice' && !fits) {
      differences.push(differs);
    }
  }

  return { complete, mustHaves, mustHavesMet, headline: complete ? headline(mustHavesMet, mustHaves) : "Didn't finish", rows, misses, differences };
}
