// SAMPLE phone plans. Every name, price and rule here is invented, to show how the
// comparison works. None of it is a real offer, and the screen says so.
//
// A fact with no official source is stored as "not confirmed" and never guessed.

export type Route = 'roaming' | 'travel_esim' | 'us_prepaid';

/** A yes-or-no fact about a plan, with where it came from. Null means nobody has confirmed it. */
export type Known = { value: boolean; source: string; checked: string } | { value: null; source: null; checked: null };

export type SamplePlan = {
  id: string;
  route: Route;
  /** "Roaming on your home plan" */
  routeName: string;
  /** The invented provider and plan. */
  name: string;
  /** The address the simulation can write to, when there is one. */
  carrierAddress: string | null;
  setupUsd: number;
  /** Monthly price at the start. */
  introUsd: number;
  /** How many months the starting price lasts. 0 means the price never changes. */
  introMonths: number;
  /** Monthly price after that. */
  thenUsd: number;
  usNumber: Known;
  needsSsn: Known;
  beforeLanding: Known;
  /** What the phone itself must be able to do. */
  phoneMust: string;
  sample: true;
};

const WEBSITE = (value: boolean, who: string): Known => ({ value, source: `${who}'s website (sample)`, checked: '2027-07-02' });
const NOT_CONFIRMED: Known = { value: null, source: null, checked: null };

export const BRIGHTLINE_ADDRESS = 'support@brightlinemobile.example';

export const SAMPLE_PLANS: SamplePlan[] = [
  {
    id: 'roaming',
    route: 'roaming',
    routeName: 'Roaming on your home plan',
    name: 'Saffron Mobile world pack',
    carrierAddress: null,
    setupUsd: 0,
    introUsd: 32,
    introMonths: 0,
    thenUsd: 32,
    usNumber: WEBSITE(false, 'Saffron Mobile'),
    needsSsn: WEBSITE(false, 'Saffron Mobile'),
    beforeLanding: WEBSITE(true, 'Saffron Mobile'),
    phoneMust: 'Nothing new. It is the SIM you already have.',
    sample: true,
  },
  {
    id: 'travel-esim',
    route: 'travel_esim',
    routeName: 'A travel eSIM',
    name: 'Hopper travel eSIM',
    carrierAddress: null,
    setupUsd: 0,
    introUsd: 11,
    introMonths: 0,
    thenUsd: 11,
    usNumber: WEBSITE(false, 'Hopper'),
    needsSsn: WEBSITE(false, 'Hopper'),
    beforeLanding: WEBSITE(true, 'Hopper'),
    phoneMust: 'Unlocked, and able to use an eSIM.',
    sample: true,
  },
  {
    id: 'us-prepaid',
    route: 'us_prepaid',
    routeName: 'A US prepaid plan',
    name: 'Brightline Mobile student plan',
    carrierAddress: BRIGHTLINE_ADDRESS,
    setupUsd: 10,
    introUsd: 25,
    introMonths: 3,
    thenUsd: 45,
    usNumber: WEBSITE(true, 'Brightline Mobile'),
    needsSsn: WEBSITE(false, 'Brightline Mobile'),
    beforeLanding: NOT_CONFIRMED,
    phoneMust: 'Unlocked.',
    sample: true,
  },
];
