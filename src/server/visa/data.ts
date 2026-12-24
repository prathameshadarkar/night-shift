// Sample data for the visa reminders screen. The consulate list is a small sample,
// and it is labelled as a sample wherever it is shown.
//
// Links: only addresses an automated check reached on 24 Dec 2026 are used as links.
// The State Department pages and the DS-160 site refused that check, so those steps
// name the official site in plain text and say the link has not been checked.

export type Consulate = { id: string; city: string; country: string };

export const SAMPLE_CONSULATES: Consulate[] = [
  { id: 'mumbai', city: 'Mumbai', country: 'India' },
  { id: 'new-delhi', city: 'New Delhi', country: 'India' },
  { id: 'chennai', city: 'Chennai', country: 'India' },
  { id: 'hyderabad', city: 'Hyderabad', country: 'India' },
  { id: 'kolkata', city: 'Kolkata', country: 'India' },
  { id: 'lagos', city: 'Lagos', country: 'Nigeria' },
  { id: 'abuja', city: 'Abuja', country: 'Nigeria' },
];

export type VisaType = { id: string; label: string };

export const SAMPLE_VISA_TYPES: VisaType[] = [
  { id: 'F-1', label: 'F-1, student' },
  { id: 'J-1', label: 'J-1, exchange visitor' },
];

export function consulateById(id: string): Consulate | null {
  return SAMPLE_CONSULATES.find((c) => c.id === id) ?? null;
}

export type StepLink = { label: string; url: string };

export type VisaStep = {
  id: string;
  title: string;
  /** One plain line saying what the step is. Never advice. */
  what: string;
  /** Checked links only. */
  links: StepLink[];
  /** An official site whose link could not be checked. Shown as plain text, never as a link. */
  unchecked: string | null;
};

/** The only addresses this screen may link to. A test checks nothing else has slipped in. */
export const CHECKED_LINKS = ['https://studyinthestates.dhs.gov/students', 'https://www.ice.gov/sevis/i901', 'https://www.fmjfee.com/i901fee/index.html'] as const;

/** The steps, in order, as the official pages list them. */
export const VISA_STEPS: VisaStep[] = [
  {
    id: 'i20',
    title: 'Get your Form I-20',
    what: 'Your school issues it once you are admitted.',
    links: [{ label: 'Study in the States, for students (DHS)', url: 'https://studyinthestates.dhs.gov/students' }],
    unchecked: null,
  },
  {
    id: 'sevis',
    title: 'Pay the I-901 SEVIS fee',
    what: 'Paid before the interview, on the official fee site.',
    links: [
      { label: 'About the I-901 SEVIS fee (ICE)', url: 'https://www.ice.gov/sevis/i901' },
      { label: 'Pay the fee (FMJfee.com)', url: 'https://www.fmjfee.com/i901fee/index.html' },
    ],
    unchecked: null,
  },
  { id: 'ds160', title: 'Fill in the DS-160 form', what: 'The online visa application form.', links: [], unchecked: 'ceac.state.gov' },
  { id: 'fee', title: 'Pay the visa fee', what: "The consulate's own instructions say how.", links: [], unchecked: 'travel.state.gov' },
  {
    id: 'booking',
    title: 'Book your interview',
    what: 'You do this yourself on the official booking site. I never log in to it, refresh it or book on it, and I will never ask for that password.',
    links: [],
    unchecked: 'travel.state.gov',
  },
  { id: 'documents', title: 'Gather your documents', what: "The consulate's own instructions list what to bring.", links: [], unchecked: 'travel.state.gov' },
  { id: 'interview', title: 'Go to your interview', what: 'Add the date below and I will show it in your own time.', links: [], unchecked: null },
];

export const NOT_ADVICE = [
  "I can't show live interview slots. They appear only inside the government's booking site, and I never log in to it, refresh it or book on it.",
  'Official wait times are monthly estimates, not open appointments.',
  "This is a checklist and reminders, not advice. Questions go to your university's international office.",
];
