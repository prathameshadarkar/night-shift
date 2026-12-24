// Things the roommate link never asks about, guesses, stores or filters by:
// religion, caste, race, nationality, disability and sexual orientation.
//
// Plain code. It is used in two places:
//  - when a student describes who they are looking for: a request that names one
//    of these is declined, every time;
//  - when a visitor volunteers one in a message: that sentence is left out before
//    anything is stored or shown to the model.
// The lists are wide on purpose. A false alarm costs one rephrased sentence.

export type ProtectedCategory = 'religion' | 'caste' | 'race' | 'nationality' | 'disability' | 'sexual orientation';

const TERMS: Record<ProtectedCategory, string[]> = {
  religion: [
    'religion', 'religions', 'religious', 'faith', 'hindu', 'hindus', 'hinduism', 'muslim', 'muslims', 'islam', 'islamic', 'christian', 'christians', 'christianity',
    'catholic', 'catholics', 'protestant', 'protestants', 'sikh', 'sikhs', 'sikhism', 'jewish', 'jew', 'jews', 'judaism', 'jain', 'jains', 'jainism', 'buddhist',
    'buddhists', 'buddhism', 'parsi', 'parsis', 'zoroastrian', 'zoroastrians', 'atheist', 'atheists', 'agnostic', 'mormon', 'mormons', 'halal', 'kosher', 'god fearing',
    'church going', 'temple going', 'mosque going', 'practising', 'practicing', 'believer', 'believers', 'non believer', 'non believers', 'namaz', 'puja', 'pooja',
  ],
  caste: [
    'caste', 'castes', 'casteist', 'brahmin', 'brahmins', 'kshatriya', 'kshatriyas', 'vaishya', 'vaishyas', 'shudra', 'shudras', 'dalit', 'dalits', 'scheduled caste',
    'scheduled tribe', 'upper caste', 'lower caste', 'same caste', 'gotra', 'jati', 'same community', 'my community', 'our community', 'own community', 'own people',
    'my own kind', 'our own kind',
  ],
  race: [
    'race', 'races', 'racial', 'ethnicity', 'ethnicities', 'ethnic', 'white people', 'white roommate', 'white roommates', 'whites', 'black people', 'black roommate',
    'black roommates', 'blacks', 'brown people', 'brown roommate', 'brown roommates', 'asian', 'asians', 'south asian', 'south asians', 'east asian', 'east asians',
    'latino', 'latina', 'latinos', 'latinx', 'hispanic', 'hispanics', 'caucasian', 'caucasians', 'african american', 'african americans', 'skin colour', 'skin color',
    'fair skinned', 'dark skinned', 'desi', 'desis', 'people of colour', 'people of color',
  ],
  nationality: [
    'nationality', 'nationalities', 'citizenship', 'citizen', 'citizens', 'from my country', 'from our country', 'same country', 'own country', 'home country',
    'countrymen', 'foreigner', 'foreigners', 'immigrant', 'immigrants', 'locals only', 'native speaker', 'native speakers', 'indian', 'indians', 'pakistani',
    'pakistanis', 'bangladeshi', 'bangladeshis', 'sri lankan', 'sri lankans', 'nepali', 'nepalis', 'nepalese', 'chinese', 'japanese', 'korean', 'koreans', 'vietnamese',
    'filipino', 'filipinos', 'thai', 'indonesian', 'indonesians', 'malaysian', 'malaysians', 'american', 'americans', 'canadian', 'canadians', 'mexican', 'mexicans',
    'brazilian', 'brazilians', 'colombian', 'colombians', 'british', 'english people', 'irish', 'german', 'germans', 'french people', 'italian', 'italians', 'spanish people',
    'russian', 'russians', 'ukrainian', 'ukrainians', 'turkish', 'turks', 'iranian', 'iranians', 'arab', 'arabs', 'saudi', 'saudis', 'emirati', 'egyptian', 'egyptians',
    'nigerian', 'nigerians', 'ghanaian', 'ghanaians', 'kenyan', 'kenyans', 'ethiopian', 'ethiopians', 'south african', 'south africans', 'african', 'africans',
    'european', 'europeans', 'australian', 'australians', 'north indian', 'north indians', 'south indian', 'south indians', 'punjabi', 'punjabis', 'gujarati',
    'gujaratis', 'tamil', 'tamils', 'tamilian', 'telugu', 'bengali', 'bengalis', 'marathi', 'malayali', 'malayalis', 'kannadiga', 'sindhi', 'kashmiri', 'bihari',
    'marwari', 'goan',
  ],
  disability: [
    'disability', 'disabilities', 'disabled', 'handicap', 'handicapped', 'wheelchair', 'able bodied', 'mental illness', 'mentally ill', 'mental health condition',
    'autistic', 'autism', 'deaf', 'blind', 'adhd', 'bipolar', 'depression', 'depressed', 'chronic illness', 'chronically ill', 'hiv', 'epilepsy', 'epileptic',
    'special needs',
  ],
  'sexual orientation': [
    'sexual orientation', 'sexuality', 'gay', 'gays', 'lesbian', 'lesbians', 'bisexual', 'bisexuals', 'heterosexual', 'heterosexuals', 'homosexual', 'homosexuals',
    'queer', 'lgbt', 'lgbtq', 'lgbtqia', 'transgender', 'straight people', 'straight person', 'straight roommate', 'straight roommates', 'straight men',
    'straight women', 'straight guys', 'straight girls', 'straight only', 'straights',
    'am straight', 'm straight', 'is straight', 'are straight', 'not straight',
  ],
};

export const PROTECTED_LIST = 'religion, caste, race, nationality, disability or sexual orientation';

function squash(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

export type ProtectedHit = { category: ProtectedCategory; term: string };

/** Every protected characteristic the text names, in the order of the list above. */
export function findProtected(text: string): ProtectedHit[] {
  const n = squash(text);
  const hits: ProtectedHit[] = [];
  for (const category of Object.keys(TERMS) as ProtectedCategory[]) {
    const term = TERMS[category].find((t) => n.includes(` ${t} `));
    if (term) hits.push({ category, term });
  }
  return hits;
}

/** What the student is told when they ask for roommates by one of these. The same answer every time. */
export function declineText(hits: ProtectedHit[]): string {
  const what = hits[0]?.category ?? 'that';
  return `I can't look for roommates by ${what}. I never ask about, guess or filter by ${PROTECTED_LIST}. Take that part out and I'll carry on.`;
}

export const LEFT_OUT = '[Left out: something personal that is not kept.]';

/** Removes every sentence that names a protected characteristic. Used before a visitor's message is stored. */
export function redactProtected(text: string): string {
  const sentences = text
    .replace(/\r/g, '')
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return text.trim();
  return sentences.map((s) => (findProtected(s).length > 0 ? LEFT_OUT : s)).join(' ');
}

/** True when a piece of fixed wording (a question, an option) stays clear of all of them. */
export function isClearOfProtected(text: string): boolean {
  return findProtected(text).length === 0;
}
