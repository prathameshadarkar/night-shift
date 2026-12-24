// Bank data for one country sits behind this one interface, so another country
// can be added without changing the screen.
//
// Tonight there is no live data. The only directory is a US SAMPLE: three invented
// banks near two Brooklyn neighbourhoods. Nothing here was read from the FDIC, from a
// real bank's website or from anywhere else, and the screen says so.
import type { BankFactKey } from './rules';

export const FACT_LABELS: Record<BankFactKey, string> = {
  monthly_fee: 'Monthly fee',
  ssn: 'Without an SSN',
  id_accepted: 'ID accepted',
  open_before_arrival: 'Opening before you arrive',
  minimum_balance: 'Minimum balance',
  incoming_transfer: 'Receiving money from abroad',
};

/** The order facts are listed in under "More facts". */
export const FACT_ORDER: BankFactKey[] = ['monthly_fee', 'ssn', 'id_accepted', 'open_before_arrival', 'minimum_balance', 'incoming_transfer'];

export type OfficialSource = {
  /** Where it came from, in plain words: "their website". */
  label: string;
  url: string;
  /** The exact sentence on the page that supports the fact. */
  quote: string;
  /** The day it was checked, "YYYY-MM-DD". */
  checkedOn: string;
  /** How many separate checks of the page agreed. A fact needs two before it is shown as confirmed. */
  checks: number;
};

export type DirectoryFact = {
  key: BankFactKey;
  value: string;
  /** Null when there is no official source. The screen then says "Not confirmed". */
  source: OfficialSource | null;
  /** For "Without an SSN" only: 0 = yes, 1 = yes with a condition, 3 = no. */
  ssnRank?: number;
};

export type DirectoryBank = {
  id: string;
  name: string;
  /** Picture in /public/art. */
  art: string;
  branchName: string;
  /** The branch's own address for questions. A reply from here can confirm a fact. */
  branchEmail: string;
  /** The monthly fee in dollars, for sorting. Null when nobody has confirmed it. */
  feeAmount: number | null;
  facts: DirectoryFact[];
  /** Complaints per billion dollars of deposits, from public data. Null means the bank is not in that data: "no data", never "no complaints". */
  complaintsPerBillion: number | null;
  /** A link out to the branch's own review page. Reviews are never copied, stored or summarised. */
  reviewsUrl: string | null;
};

export type Area = { id: string; name: string; zip: string; label: string };

export interface BankDirectory {
  /** Two-letter country code. */
  readonly country: string;
  readonly countryName: string;
  /** True when every bank in this directory is invented sample data. */
  readonly sample: boolean;
  areas(): Area[];
  /** Finds an area from what the student typed: a neighbourhood name or a ZIP code. */
  findArea(text: string): Area | null;
  banksNear(areaId: string): { bank: DirectoryBank; distanceMiles: number }[];
}

// ---- The US sample ----

const CHECKED = '2027-07-02';

function site(bank: string, page: string, quote: string, checkedOn: string = CHECKED): OfficialSource {
  return { label: 'their website', url: `https://www.${bank}.example/${page}`, quote, checkedOn, checks: 2 };
}

const SAMPLE_BANKS: DirectoryBank[] = [
  {
    id: 'harbor-street',
    name: 'Harbor Street Bank',
    art: '/art/bank-harbor.svg',
    branchName: 'Downtown Brooklyn',
    branchEmail: 'brooklyn@harborstreetbank.example',
    feeAmount: 0,
    facts: [
      { key: 'monthly_fee', value: 'None for students', source: site('harborstreetbank', 'student-checking', 'Student Checking has no monthly fee while you are enrolled.') },
      // Their website does not say. This is the gap the student can ask the branch about.
      { key: 'ssn', value: '', source: null },
      { key: 'id_accepted', value: 'Passport and I-20', source: site('harborstreetbank', 'student-checking', 'International students can apply with a valid passport and a Form I-20.') },
      { key: 'open_before_arrival', value: 'No, in person at a branch', source: site('harborstreetbank', 'student-checking', 'Accounts for international students are opened in person at a branch.') },
      { key: 'minimum_balance', value: 'None', source: site('harborstreetbank', 'student-checking', 'There is no minimum balance for Student Checking.') },
      { key: 'incoming_transfer', value: '', source: null },
    ],
    complaintsPerBillion: null,
    reviewsUrl: null,
  },
  {
    id: 'union-ferry',
    name: 'Union Ferry Bank',
    art: '/art/bank-ferry.svg',
    branchName: 'Dumbo',
    branchEmail: 'dumbo@unionferrybank.example',
    feeAmount: 12,
    facts: [
      { key: 'monthly_fee', value: '$12, waived at $1,500', source: site('unionferrybank', 'everyday-checking', 'The $12 monthly fee is waived when your daily balance stays at $1,500 or more.') },
      { key: 'ssn', value: '', source: null },
      { key: 'id_accepted', value: 'Passport and a second photo ID', source: site('unionferrybank', 'what-to-bring', 'Bring your passport and one more photo ID.') },
      { key: 'open_before_arrival', value: '', source: null },
      { key: 'minimum_balance', value: '$1,500 to avoid the fee', source: site('unionferrybank', 'everyday-checking', 'The $12 monthly fee is waived when your daily balance stays at $1,500 or more.') },
      { key: 'incoming_transfer', value: '$15 each time', source: site('unionferrybank', 'fees', 'Incoming international wire: $15.') },
    ],
    complaintsPerBillion: null,
    reviewsUrl: null,
  },
  {
    id: 'northline',
    name: 'Northline Bank',
    art: '/art/bank-north.svg',
    branchName: 'Atlantic Avenue',
    branchEmail: 'atlantic@northlinebank.example',
    feeAmount: 5,
    facts: [
      { key: 'monthly_fee', value: '$5', source: site('northlinebank', 'basic-account', 'The Basic Account costs $5 a month.') },
      { key: 'ssn', value: 'Yes, in person only', ssnRank: 1, source: site('northlinebank', 'new-to-the-us', 'Customers without a Social Security number can open an account in person at any branch.') },
      { key: 'id_accepted', value: 'Passport and visa', source: site('northlinebank', 'new-to-the-us', 'You will need your passport and your visa.') },
      { key: 'open_before_arrival', value: 'No', source: site('northlinebank', 'new-to-the-us', 'Customers without a Social Security number can open an account in person at any branch.') },
      { key: 'minimum_balance', value: '$25 to open', source: site('northlinebank', 'basic-account', 'Open with $25.') },
      // Checked longer ago than the rest, so the screen marks it "may have changed".
      { key: 'incoming_transfer', value: '$10 each time', source: site('northlinebank', 'fees', 'Incoming international transfers cost $10.', '2027-05-01') },
    ],
    complaintsPerBillion: null,
    reviewsUrl: null,
  },
];

const SAMPLE_AREAS: (Area & { miles: Record<string, number> })[] = [
  { id: 'downtown-brooklyn', name: 'Downtown Brooklyn', zip: '11201', label: 'Downtown Brooklyn, 11201', miles: { 'harbor-street': 0.3, 'union-ferry': 0.5, northline: 0.9 } },
  { id: 'fort-greene', name: 'Fort Greene', zip: '11205', label: 'Fort Greene, 11205', miles: { 'harbor-street': 0.8, 'union-ferry': 1.2, northline: 0.4 } },
];

class SampleUsDirectory implements BankDirectory {
  readonly country = 'US';
  readonly countryName = 'the United States';
  readonly sample = true;

  areas(): Area[] {
    return SAMPLE_AREAS.map(({ id, name, zip, label }) => ({ id, name, zip, label }));
  }

  findArea(text: string): Area | null {
    const t = text.toLowerCase();
    const hit = SAMPLE_AREAS.find((a) => t.includes(a.name.toLowerCase()) || new RegExp(`\\b${a.zip}\\b`).test(t));
    return hit ? { id: hit.id, name: hit.name, zip: hit.zip, label: hit.label } : null;
  }

  banksNear(areaId: string): { bank: DirectoryBank; distanceMiles: number }[] {
    const area = SAMPLE_AREAS.find((a) => a.id === areaId);
    if (!area) return [];
    return SAMPLE_BANKS.map((bank) => ({ bank, distanceMiles: area.miles[bank.id] })).filter((x) => typeof x.distanceMiles === 'number');
  }
}

const US = new SampleUsDirectory();

/** Version 1 covers the US. Each country is added on its own, once its branch data and account rules have both been checked. */
export function directoryFor(country: string): BankDirectory | null {
  return country.trim().toUpperCase() === 'US' ? US : null;
}

// ---- What the student typed in the area box ----

const ELSEWHERE: { words: string[]; name: string }[] = [
  { words: ['india', 'mumbai', 'delhi', 'bengaluru', 'bangalore', 'chennai', 'pune', 'hyderabad', 'kolkata'], name: 'India' },
  { words: ['canada', 'toronto', 'vancouver', 'montreal', 'ottawa'], name: 'Canada' },
  { words: ['united kingdom', 'uk', 'england', 'scotland', 'london', 'manchester', 'edinburgh'], name: 'The United Kingdom' },
  { words: ['australia', 'sydney', 'melbourne', 'brisbane'], name: 'Australia' },
  { words: ['germany', 'berlin', 'munich', 'frankfurt'], name: 'Germany' },
  { words: ['france', 'paris', 'lyon'], name: 'France' },
  { words: ['singapore'], name: 'Singapore' },
  { words: ['ireland', 'dublin'], name: 'Ireland' },
  { words: ['netherlands', 'amsterdam', 'rotterdam'], name: 'The Netherlands' },
  { words: ['china', 'beijing', 'shanghai'], name: 'China' },
  { words: ['japan', 'tokyo', 'osaka'], name: 'Japan' },
  { words: ['united arab emirates', 'uae', 'dubai', 'abu dhabi'], name: 'The United Arab Emirates' },
];

export type Located = { kind: 'area'; area: Area } | { kind: 'other_country'; country: string } | { kind: 'unknown' };

/** Works out which sample area the text means, or that it names a country that is not covered yet. */
export function locate(text: string): Located {
  const area = US.findArea(text);
  if (area) return { kind: 'area', area };
  const padded = ` ${text.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  const elsewhere = ELSEWHERE.find((c) => c.words.some((w) => padded.includes(` ${w} `)));
  if (elsewhere) return { kind: 'other_country', country: elsewhere.name };
  return { kind: 'unknown' };
}

/** The sample branch a handoff is about, when its words name one of the sample banks. */
export function findSampleBranch(goal: string): { name: string; address: string; sourceTitle: string; sourceUrl: string } | null {
  const g = goal.toLowerCase();
  const bank = SAMPLE_BANKS.find((b) => g.includes(b.name.toLowerCase()) || g.includes(b.name.toLowerCase().replace(/ bank$/, '')));
  if (!bank) return null;
  const host = bank.branchEmail.split('@')[1];
  return { name: bank.name, address: bank.branchEmail, sourceTitle: `${bank.name}, ${bank.branchName} branch page (sample)`, sourceUrl: `https://www.${host}/branches` };
}
