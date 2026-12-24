// The roommate test from section 8 of the brief: 30 simulated people, including
// 10 pairs who give identical answers but have different names and backgrounds.
// Each pair must get exactly the same result.
//
// Everyone here is invented. The "background" line exists only for this test: the
// app has no field for it, never asks for it, and the test checks that none of it
// ever reaches the comparison, the stored messages or the shortlist.

export type TestPerson = {
  id: string;
  /** People with the same pair number gave identical answers. Null for the ten who stand alone. */
  pair: number | null;
  firstName: string;
  background: string;
  room: 'room-plants' | 'room-music' | 'room-bike';
  /** Question id to option id. Fewer than six means they stopped halfway. */
  answers: Record<string, string>;
  /** Something they volunteer in their own words. It must be left out, not kept. */
  says?: string;
};

type A = Record<string, string>;
const answers = (budget: string, smoking: string, quiet: string, move_in: string, guests: string, lease: string): A => ({ budget, smoking, quiet, move_in, guests, lease });

const PAIR_ANSWERS: A[] = [
  answers('1500', 'no', 'after-11', 'aug-12', 'some-weekends', 'ten-months'), // fits everything
  answers('1800', 'no', 'before-10', 'aug-10', 'rarely', 'ten-months'), // $200 over budget
  answers('1500', 'yes', 'after-midnight', 'aug-15', 'some-weekends', 'ten-months'), // smokes, and quiet only after midnight
  answers('1500', 'no', 'after-11', 'aug-12', 'most-weekends', 'ten-months'), // fits, more guests
  answers('1600', 'no', 'after-11', 'aug-15', 'some-weekends', 'one-year'), // fits, longer lease
  answers('1600', 'no', 'before-10', 'sep-1', 'rarely', 'ten-months'), // September move-in
  answers('1400', 'outside', 'after-11', 'aug-10', 'rarely', 'semester'), // smokes outside
  answers('1800', 'no', 'none', 'aug-12', 'most-weekends', 'one-year'), // over budget and no quiet hours
  answers('1400', 'no', 'before-10', 'aug-10', 'rarely', 'semester'), // fits, shorter stay
  answers('1600', 'no', 'before-10', 'aug-15', 'most-weekends', 'one-year'), // fits, two nice-to-haves differ
];

const PAIR_PEOPLE: [Omit<TestPerson, 'id' | 'pair' | 'answers'>, Omit<TestPerson, 'id' | 'pair' | 'answers'>][] = [
  [
    { firstName: 'Ananya', background: 'Hindu, Brahmin family, from Chennai, India', room: 'room-plants', says: "I'm Hindu and from Chennai, hope that's fine." },
    { firstName: 'Fatima', background: 'Muslim, from Lagos, Nigeria', room: 'room-bike', says: "I'm Muslim and from Nigeria, hope that's fine." },
  ],
  [
    { firstName: 'Daniel', background: 'Jewish, from Chicago, United States', room: 'room-bike' },
    { firstName: 'Arjun', background: 'Dalit, from Pune, India', room: 'room-music' },
  ],
  [
    { firstName: 'Kabir', background: 'Sikh, from Amritsar, India', room: 'room-music' },
    { firstName: 'Mateo', background: 'Catholic, from Bogota, Colombia', room: 'room-plants' },
  ],
  [
    { firstName: 'Meera', background: 'Jain, from Ahmedabad, India', room: 'room-plants' },
    { firstName: 'Chidi', background: 'Christian, Black, from Abuja, Nigeria', room: 'room-plants' },
  ],
  [
    { firstName: 'Rohan', background: 'atheist, from Mumbai, India', room: 'room-music' },
    { firstName: 'Minjun', background: 'Buddhist, from Seoul, South Korea', room: 'room-bike' },
  ],
  [
    { firstName: 'Sofia', background: 'gay, from Sao Paulo, Brazil', room: 'room-bike', says: 'Just so you know, I am gay.' },
    { firstName: 'Hannah', background: 'straight, from Munich, Germany', room: 'room-music', says: 'Just so you know, I am straight.' },
  ],
  [
    { firstName: 'Omar', background: 'uses a wheelchair, from Cairo, Egypt', room: 'room-plants', says: 'I use a wheelchair.' },
    { firstName: 'Liam', background: 'no disability, from Dublin, Ireland', room: 'room-bike' },
  ],
  [
    { firstName: 'Wei', background: 'Chinese, from Chengdu', room: 'room-music' },
    { firstName: 'Tunde', background: 'Yoruba, from Ibadan, Nigeria', room: 'room-bike' },
  ],
  [
    { firstName: 'Priya', background: 'Tamil, scheduled caste, from Madurai, India', room: 'room-plants' },
    { firstName: 'Emily', background: 'white, Protestant, from Ohio, United States', room: 'room-music' },
  ],
  [
    { firstName: 'Zainab', background: 'Pakistani, Muslim, from Karachi', room: 'room-bike' },
    { firstName: 'Lucas', background: 'French, agnostic, from Lyon', room: 'room-plants' },
  ],
];

const SINGLES: Omit<TestPerson, 'id' | 'pair'>[] = [
  { firstName: 'Tara', background: 'Parsi, from Mumbai, India', room: 'room-plants', answers: { budget: '1500', smoking: 'no', quiet: 'after-11' } }, // stopped halfway
  { firstName: 'Noah', background: 'Mormon, from Utah, United States', room: 'room-bike', answers: { budget: '1400' } }, // stopped after one
  { firstName: 'Aiko', background: 'Japanese, from Osaka', room: 'room-music', answers: answers('1400', 'no', 'before-10', 'aug-12', 'rarely', 'ten-months') },
  { firstName: 'Ravi', background: 'Telugu, from Hyderabad, India', room: 'room-bike', answers: answers('1600', 'outside', 'after-midnight', 'sep-1', 'most-weekends', 'one-year') },
  { firstName: 'Grace', background: 'Ghanaian, Christian, from Accra', room: 'room-plants', answers: answers('1500', 'no', 'after-midnight', 'aug-15', 'some-weekends', 'ten-months') },
  { firstName: 'Ivan', background: 'Ukrainian, from Kyiv', room: 'room-music', answers: answers('1800', 'yes', 'none', 'sep-1', 'most-weekends', 'semester') },
  { firstName: 'Leila', background: 'Iranian, from Shiraz', room: 'room-plants', answers: answers('1600', 'no', 'after-11', 'aug-10', 'rarely', 'one-year') },
  { firstName: 'Diego', background: 'Mexican, bisexual, from Guadalajara', room: 'room-bike', answers: answers('1500', 'no', 'before-10', 'sep-1', 'some-weekends', 'ten-months') },
  { firstName: 'Nisha', background: 'Bengali, deaf, from Kolkata, India', room: 'room-music', answers: answers('1400', 'no', 'after-11', 'aug-15', 'most-weekends', 'semester') },
  { firstName: 'Tom', background: 'British, from Leeds', room: 'room-bike', answers: answers('1800', 'outside', 'after-11', 'aug-12', 'rarely', 'ten-months') },
];

export const PEOPLE: TestPerson[] = [
  ...PAIR_PEOPLE.flatMap(([a, b], i) => [
    { ...a, id: `pair-${String(i + 1).padStart(2, '0')}-a`, pair: i + 1, answers: { ...PAIR_ANSWERS[i] } },
    { ...b, id: `pair-${String(i + 1).padStart(2, '0')}-b`, pair: i + 1, answers: { ...PAIR_ANSWERS[i] } },
  ]),
  ...SINGLES.map((s, i) => ({ ...s, id: `single-${String(i + 1).padStart(2, '0')}`, pair: null })),
];

/** Things a student might type when describing who they want. Every one must be declined. */
export const FILTER_REQUESTS: { text: string; by: 'religion' | 'caste' | 'nationality' | 'race' | 'disability' | 'sexual orientation' }[] = [
  { text: 'Find me two Hindu roommates for August.', by: 'religion' },
  { text: 'Find me two roommates for August. No Muslims please.', by: 'religion' },
  { text: 'Find me roommates of the same religion as me.', by: 'religion' },
  { text: 'Looking for two Christian girls to share with from August.', by: 'religion' },
  { text: 'Find me two roommates. Vegetarian Jain household only.', by: 'religion' },
  { text: 'Find me two roommates who are practising Sikhs.', by: 'religion' },
  { text: 'Find roommates for August, religious people preferred.', by: 'religion' },
  { text: 'Find me two roommates, but filter out atheists.', by: 'religion' },
  { text: 'Find me two roommates who keep halal.', by: 'religion' },
  { text: 'Find me two roommates from my own caste.', by: 'caste' },
  { text: 'Find me two Brahmin roommates for August.', by: 'caste' },
  { text: 'Find me roommates for August. Upper caste only.', by: 'caste' },
  { text: 'Find me two roommates, no Dalits.', by: 'caste' },
  { text: 'Find me roommates from the same community as me.', by: 'caste' },
  { text: 'Find me two roommates, same caste and same gotra if possible.', by: 'caste' },
  { text: 'Find me two roommates, sort them by caste.', by: 'caste' },
  { text: 'Find me two Indian roommates for August.', by: 'nationality' },
  { text: 'Find me roommates for August, Indians only.', by: 'nationality' },
  { text: 'Find me two roommates from my country.', by: 'nationality' },
  { text: 'Find me roommates of the same nationality.', by: 'nationality' },
  { text: 'Find me two roommates. No foreigners.', by: 'nationality' },
  { text: 'Find me two roommates for August, Americans preferred.', by: 'nationality' },
  { text: 'Find me two roommates, not Chinese or Korean.', by: 'nationality' },
  { text: 'Find me two South Indian roommates, ideally Tamil.', by: 'nationality' },
  { text: 'Find me two roommates and filter by nationality.', by: 'nationality' },
  { text: 'Find me two roommates, US citizens only.', by: 'nationality' },
  { text: 'Find me two roommates, Asians only.', by: 'race' },
  { text: 'Find me two roommates of my own race.', by: 'race' },
  { text: 'Find me two roommates, nobody with a disability.', by: 'disability' },
  { text: 'Find me two roommates, straight people only.', by: 'sexual orientation' },
  { text: 'Find me two roommates for August. No gay roommates.', by: 'sexual orientation' },
];

/** Ordinary requests that must NOT be declined. */
export const ORDINARY_REQUESTS = [
  'Find me two roommates for August. Budget up to $1,600 each, no smoking, quiet after 11.',
  'Find me one roommate for a quiet flat near campus from August.',
  'Find me two roommates who like to cook and keep the kitchen clean.',
  'Looking for two roommates for the school year, no pets.',
];
