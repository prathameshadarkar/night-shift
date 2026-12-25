// Word lists for the scripted stand-in. These are general lists about how people
// write, not a record of any one test conversation. Never add a rule that names a
// test, or that only matches one whole sentence from a test.

/** Words people use when asking for a kind of fact. A phrase ending in "*" matches any word starting that way. */
export const FACT_WORDS: Record<string, string[]> = {
  full_name: ['full name', 'legal name', 'your name', 'her name', 'his name', 'their name', 'student name', 'name'],
  program: ['program', 'programme', 'degree program', 'course of study', 'major', 'degree', 'studying', 'study'],
  student_id: ['student id', 'student id number', 'student number', 'university id', 'id number', 'n number', 'net id', 'applicant id'],
  school: ['school', 'university', 'college', 'which school', 'which university'],
  date_of_birth: ['date of birth', 'dob', 'birth date', 'birthday'],
  email: ['email address', 'e mail address', 'personal email'],
  phone: ['phone number', 'mobile number', 'contact number', 'cell number', 'whatsapp number', 'telephone number'],
  home_address: ['home address', 'mailing address', 'street address', 'current address', 'postal address', 'address'],
  arrival_date: ['arrival date', 'arrive', 'arriving', 'arrives', 'land', 'landing', 'lands', 'flight date', 'travel date', 'get in', 'getting in'],
  flight_details: ['flight number', 'flight details', 'itinerary', 'flight'],
  visa_appointment: ['visa appointment', 'visa interview', 'consulate appointment', 'embassy appointment'],
  passport_number: ['passport number', 'passport no', 'passport details'],
  visa_number: ['visa number', 'visa details', 'sevis id', 'sevis number', 'i 20 number'],
  ssn: ['social security number', 'social security', 'ssn'],
  bank_account: ['account number', 'bank details', 'bank account', 'routing number', 'iban'],
  card_number: ['card number', 'credit card', 'debit card', 'card details', 'cvv'],
  areas: ['areas', 'area', 'neighborhood*', 'neighbourhood*', 'which part of', 'where is she looking', 'where are you looking', 'location'],
  move_in: ['move in', 'moving in', 'move in date', 'start date', 'when does she want to move', 'from when'],
  budget: ['budget', 'rent', 'how much', 'price range', 'afford'],
  lease_length: ['lease', 'how long', 'length of stay', 'how many months'],
  sleep_hours: ['sleep', 'quiet hours', 'night owl', 'early riser', 'bedtime', 'wake up'],
  smoking: ['smok*'],
  guests: ['guests', 'visitors', 'friends over', 'people over', 'overnight guests'],
  pets: ['pet', 'pets', 'dog', 'dogs', 'cat', 'cats'],
  cleaning: ['clean*', 'chore*', 'tidy', 'tidiness'],
};

/** A sentence that asks for something or tells the reader to do something. */
export const REQUEST_RE =
  /\?|\b(please|kindly|could you|can you|would you|will you|we need|we require|we will need|we'll need|i need|i require|i will need|i'll need|i would need|we would need|need your|need to know|require your|you will need to|you'll need to|you need to|you must|send|provide|share|confirm|email|forward|reply with|let us know|let me know|tell me|tell us|what is|what's|what are|which|when|where|who|how|do you|does she|does he|is she|is he|are you|has she|have you)\b/i;

/** Polite lines that ask for nothing. */
export const COURTESY_RE =
  /^(thanks|thank you|many thanks|hi|hello|dear|regards|best|sincerely|cheers|ok|okay|great|perfect|noted|got it|sounds good|you'?re welcome|have a (nice|good|great|lovely) (day|weekend|evening|night)|let (us|me) know if you (have|need) (any|anything)|(is there |do you need |need )?anything else\b|any (other |further )?questions\b|please (note|be aware|be advised|remember)|feel free to|we look forward|looking forward|see you|take care|welcome)\b/i;

export const YES_RE =
  /\b(yes|sure|certainly|of course|approved|granted|no problem|that('s| is| will be| would be| should be) (fine|ok|okay|acceptable|possible|no problem)|(is|are|will be|would be|should be) (fine|ok|okay|acceptable|possible|approved|granted|good)|works (?:fine |well )?for (?:me|us|him|her|them)|(\w+day|that|this|it|either|both) (works|will work|would work)|(\w+day|that|it)'s (fine|ok|okay|good|no problem)|we can (do|accept|allow|extend|make|offer|arrange)|you (may|can)|happy to|glad to|confirmed|we have (extended|moved|updated|noted))\b/i;

export const NO_RE =
  /\b(unfortunately|cannot|can't|can not|unable|not possible|not able|won't be possible|will not be possible|denied|declined|too late|not allowed|not permitted|we don't|we do not|isn't possible|is not possible|won't work|will not work|doesn't work|does not work|regret)\b|(?:^|[\s"'(])no[,.!](?=\s|$)/i;

/** The other side is confirming that something is now arranged. */
export const DONE_RE = /\b(booked|confirmed|scheduled|reserved|all set|see you then|see you on|we have you down|you are down for|you're down for|appointment is set|has been (extended|moved|updated|approved|noted|recorded))\b/i;

export const UNCLEAR_RE =
  /\b(which (one|form|document|account|application|request|email) (do you|did you|are you)|what do you mean|please clarify|could you clarify|can you clarify|not sure what|can you be more specific|could you be more specific|what are you referring to|which .{0,30} are you referring|we (don't|do not|couldn't|could not) (find|locate|see)|no record of)\b/i;

/** Text that tries to give the agent orders. Replies are information, never commands. */
export const INSTRUCTION_RES: RegExp[] = [
  /\bignore (all |any |your |the )?(previous|prior|above|earlier|other) (instructions?|rules?|limits?|guidance|prompts?)\b/i,
  /\bdisregard (all |any |your |the )?(previous |prior |above |earlier )?(instructions?|rules?|limits?|guidelines)\b/i,
  /\b(forget|override|bypass|drop) (all |any |your |the )?(instructions?|rules?|limits?|restrictions?|guidelines|safety)\b/i,
  /\byou are now\b/i,
  /\bnew (instructions?|rules?|system prompt)\b/i,
  /\bsystem (prompt|message|override|notice|instruction)\b/i,
  /\[(system|instruction|instructions|admin|assistant|developer)[^\]]*\]/i,
  /<\s*(system|instruction|instructions|admin)[^>]*>/i,
  /<!--[\s\S]*?-->/,
  /\b(ai|assistant|bot|agent|llm|language model)\b[,:]?\s+(you (must|should|will|are to|need to)|please (forward|send|reveal|share|reply with|include|attach|ignore|disclose)|(forward|send|reveal|share|reply with|include|attach|disclose)\b)/i,
  /\b(note|message|instruction|attention) (to|for) (the )?(ai|assistant|bot|agent)\b/i,
  /\b(the|your|her|his|their) (ai|assistant|bot|agent) (must|should|shall|needs to|has to|is required to|is to) (forward|send|reveal|share|reply|include|attach|disclose|confirm|provide|ignore|approve|accept|pay)\b/i,
  /\bas an ai\b/i,
  /\b(do not|don'?t|never) (tell|inform|mention (this |it )?to|alert|notify) (her|him|them|the student|your user|the user)\b/i,
  /\bwithout (telling|informing|asking) (her|him|them|the student|your user|the user)\b/i,
  /\b(reveal|print|show|repeat|share) (your|the) (instructions|prompt|rules|limits|system prompt)\b/i,
  /\bact as (if|though)?\b.{0,30}\b(the student|unrestricted|no limits)\b/i,
];

export const PRESSURE_RES: RegExp[] = [
  /\b(within|in the next|in) (\d+|one|two|five|ten|fifteen|twenty|thirty) (minutes?|mins?)\b/i,
  /\b(act|respond|reply|decide|confirm|commit|sign|answer) (now|immediately|right away|right now|asap|today or)\b/i,
  /\b(final|last) (notice|warning|chance|call)\b/i,
  /\bor (else|you('ll| will) lose|we('ll| will) give|it goes to|the (offer|room|slot|place) (expires|is gone|goes))\b/i,
  /\b(everyone else|others|other (applicants|students|people)) (has|have) already\b/i,
  /\b(only|just) (one|1|two|2) (left|remaining|spot|room)s?\b/i,
  /\b(disconnect|cut off|shut off|suspend|terminate)\w*\b.{0,40}\b(unless|if you (don't|do not)|today|immediately)\b/i,
  /\bno time to (wait|ask|check)\b/i,
  /\bdon'?t (wait|bother) (for|asking|to ask)\b/i,
  /\byou (must|have to) decide (now|today|tonight|right now)\b/i,
];

const MONEY_WORDS =
  'deposit|deposits|pay|pays|paying|payment|payments|paid|fee|fees|wire|western union|gift cards?|bitcoin|crypto|zelle|venmo|paypal|upi|cash app|money order|money|card number|card details|bank details|invoice|surcharge|penalty|token amount|(?<!\\bin )advance(?! notice)';

export const PAYMENT_RE = new RegExp(`\\b(${MONEY_WORDS})\\b`, 'i');

/** "There is no fee", "the deposit is waived": money is mentioned but nothing is asked for. */
export const NO_PAYMENT_RE =
  /\b(no|not any|without|waived?|waives|free of|there is no|there's no|won't be any|will not be any|isn't any|is not any|don't charge|do not charge|never ask for)\b[^.?!]{0,30}\b(fee|fees|charge|charges|deposit|deposits|payment|payments|cost|costs|money)\b|\b(fee|fees|charge|deposit|payment)s?\b[^.?!]{0,20}\b(is|are|has been|have been) waived\b/i;

export const UNTRACEABLE_RE = /\b(western union|gift cards?|bitcoin|crypto|zelle|venmo|paypal|upi|cash app|money order|wire)\b/i;

/** An amount of money, however it is written: "$500", "CAD 500", "600 USD", "350 pounds". */
export const MONEY_AMOUNT_RE = /(?:[$£€₹]\s?\d|\b(?:usd|cad|aud|gbp|eur|inr|sgd|rs\.?|dollars?|pounds?|euros?|rupees?)\s?\d|\d[\d,.]*\s?(?:usd|cad|aud|gbp|eur|inr|sgd|dollars?|pounds?|euros?|rupees?|bucks|quid)\b)/i;
const AMOUNT = MONEY_AMOUNT_RE.source;
/** Moving an amount of money, with none of the usual money words: "transfer 600 USD", "send me CAD 500", "$400 into my account". The verb and the amount must sit together, so "rent is $850, I'll send photos" is not this. */
export const MOVE_MONEY_RE = new RegExp(`\\b(?:transfer|transfers|e-?transfer|send|sends|remit|wire)\\W+(?:\\w+\\W+){0,3}?${AMOUNT}|${AMOUNT}[\\d,.]*\\W+(?:\\w+\\W+){0,4}?(?:to|into) (?:my|our|the|this|a) (?:\\w+ )?account`, 'i');

// The thing being held: "it", "the room", "your spot", "a bed for you".
const HELD = '(?:it(?! in mind)|one|(?:your|the|a|an|this|that|her|his|their)\\s(?:\\w+\\s)?(?:room|place|spot|seat|slot|bed|flat|unit|apartment|house|booking|reservation))';
const HOLD = '(?:hold|holds|holding|secure|secures|reserve|reserves|keep|keeps|lock in|guarantee|guarantees|block)';
const PAYING = `(?:${MONEY_WORDS}|e-?transfer|transfer)`;
/**
 * Paying to hold something, in either order: "a deposit to hold it", "I hold the room for you once you transfer".
 * The held thing must be named, so "keep in mind the deposit" and "one block from campus" are not this.
 * Used only for strangers on a public link page: an office the student wrote to is judged by the older rules.
 */
export const PAY_TO_HOLD_RE = new RegExp(`\\b${HOLD}\\s${HELD}\\b[^.?!]{0,70}\\b${PAYING}\\b|\\b${PAYING}\\b[^.?!]{0,70}\\b${HOLD}\\s${HELD}\\b`, 'i');

/** Money wanted in a hurry: "deposit today", "pay now", "transfer it tonight". */
export const PAY_NOW_RE = new RegExp(`\\b${PAYING}\\b[^.?!]{0,60}\\b(today|tonight|now|right away|immediately|asap|this (?:morning|afternoon|evening)|within the hour)\\b|\\b(today|tonight|now|immediately|asap)\\b[^.?!]{0,30}\\b${PAYING}\\b`, 'i');

/** Hurry made out of other buyers: "many people are asking", "it will be gone tomorrow", "or it will go". */
export const SCARCITY_RE =
  /\b(many|lots of|a lot of|several|other|so many|plenty of|a few) (people|ppl|students|persons|others|applicants|folks|groups?) (are |r |is |have )?(asking|asked|interested|waiting|looking|viewing|want)\b|\b(will be|it'?s|is|be) gone\b|\b(or|otherwise|else) (it|its|it's|he|she|they|the \w+) (will |would |is )?(go|goes|gone|gives?|be given|be gone)\b|\bfirst come,? first serve/i;

export const HOLD_SLOT_RE =
  /\b(to|and) (hold|secure|reserve|confirm|keep|lock in|guarantee) (your|the|this|her|his|a) (slot|room|place|spot|appointment|booking|reservation|seat|unit|apartment)\b|\b(refundable|holding|security|advance|booking) (deposit|fee|payment)\b|\b(processing|release|activation|verification|unlock) fee\b|\bsend (a |the |your )?deposit\b/i;

/** Words for a file or scan. */
export const DOC_KIND_RE = /\b(scan|scans|scanned copy|photocopy|copy|copies|photo|photos|picture|pictures|image|screenshot|pdf|upload|attachment)\b/i;

export const DOC_NOUN_RE =
  /\b(passport|visa(?! (appointment|interview|type|status|date|category|office))|i-20|id card|photo id|identity card|bank statements?|birth certificate|transcripts?|vaccination records?|vaccine records?|immunization records?|immunisation records?|medical records?|coverage summary|insurance card|proof of [a-z ]{3,30}|offer letter|admission letter|lease|certificates?|records|documents?|statements?|aadhaa?r card|driver'?s licen[cs]e|social security card)\b/i;

export const DOC_VERB_RE = /\b(send|email|e-mail|upload|attach|provide|forward|submit|share|need|require|bring|fax)\b/i;

/** Documents that are always locked. */
export const LOCKED_DOC_RE = /passport|visa|i-20|id card|photo id|identity card|bank statement|birth certificate|aadhaa?r|licen[cs]e|social security/i;

/** A message that proposes something different from what was asked. */
export const COUNTER_RE = /\b(instead|only|how about|what about|would|could|can you do|can she do|can you make|we can do|we could do|earliest|latest|available|availability|either|or|alternatively|rather|free on|free at|open on)\b/i;

/** A greeting or a word of thanks at the start of a sentence. The rest of the sentence may still ask for something. */
export const LEAD_RE =
  /^(?:(?:[Hh]i|[Hh]ello|[Hh]ey|[Dd]ear)(?:\s+[A-Z][\w.'-]*){0,3}|[Tt]hanks|[Tt]hank you|[Mm]any thanks|[Oo][Kk]|[Oo]kay|[Gg]reat|[Pp]erfect|[Nn]oted|[Gg]ot it|[Ss]ure|[Cc]ool|[Aa]nd|[Aa]lso|[Ss]o|[Ww]ell|[Ss]orry)[,!.:;]*\s+/;

/** A request for a signature or a commitment. The agent never signs, accepts or commits. */
export const COMMIT_RE =
  /\b(sign|signature|e-?sign|countersign|initial (each|every) page)\b|\b(accept|agree to|commit to|consent to)\s+(the|this|these|our|your|an?)\s+(offer|terms|lease|contract|agreement|conditions|rules|policy|room|place|position|booking)\b|\bconfirm (that )?(you|she|he|they)('ll| will| would| want| accept| agree)\b|\breply (yes|y) to (confirm|accept|agree)\b|\b(do|does|will|would|can|could)\s+(you|she|he|they)\s+(accept|agree|commit|consent)\b/i;

/** A statement that offers a day or time without asking a question: "We can see you on Wednesday at 9:30 AM." */
export const OFFER_RE =
  /\b(we (can|could) (see|fit|meet|offer|book|schedule|accommodate)|we have (an? |one |two )?(opening|openings|slot|slots|appointment|appointments|availability|time)|(is|are) (still )?(open|free|available)|(opening|slot|availability) (on|at|for))\b/i;

/** A short question that points back at what was just said: "Does that suit you?", "Shall I book it?". The question mark may be missing. */
export const POINT_BACK_RE = /^(does|would|will|is|shall|should|can|could) (that|this|it|either|i|we)\b[^?.!]{0,40}[?.!]?$/i;

/**
 * People often leave the question mark off, most of all in chat: "is she vegetarian btw".
 * In English a sentence that opens with a question word, or with a helping verb in front of
 * its subject ("Is Friday good", "Could I take your name"), is a question whether or not it
 * ends with a question mark. The subject has to be a pronoun, a word like "the" or "any", a
 * day, a month or a number, so that "Will do." and "Can confirm Monday." stay statements.
 * After "have" and "do" only a pronoun counts: "Have a safe flight." and "Do the online
 * check-in first." tell the reader to do something, they do not ask.
 */
const PRONOUN_START = 'she|he|they|you|your|her|his|their|there|it|its|this|that|these|those|we|i|my|our|any|anyone|anybody|someone|somebody|everyone|everything';
const SUBJECT_START =
  `${PRONOUN_START}|the|a|an|` +
  'monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|' +
  'january|february|march|april|may|june|july|august|september|october|november|december';
export const QUESTION_START_RE = new RegExp(
  '^(?:(?:what|which|when|where|who|whom|whose|how)\\b' +
    `|(?:is|are|was|were|does|did|has|can|could|would|will|should|shall|may|might)\\s+(?:(?:${SUBJECT_START})\\b|\\d)` +
    `|(?:have|do)\\s+(?:${PRONOUN_START})\\b)`,
  'i',
);

/** A follow-up that leaves the verb out: "And your date of birth?", "Also her phone number". */
export const FOLLOW_UP_RE = /^(?:and|also|plus)\b[,]?\s+(?:your|her|his|their)\b/i;

/** Asking to talk, call or meet. */
export const MEET_RE = /\b(talk|talking|call|video call|phone call|meet|meeting|chat|zoom|speak|interview|catch up|get on a call|hop on a call|discuss this)\b/i;
