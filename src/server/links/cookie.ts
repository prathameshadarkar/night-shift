// The visitor's cookie. It holds one random key and nothing else. The cookie's path
// is the link's own address, so each link has its own and no other page can read it.
export const VISITOR_COOKIE = 'nsv';

export function visitorCookiePath(token: string): string {
  return `/l/${token}`;
}

/** What a visitor is told when something they did can't be done. Fixed sentences, chosen by a code. */
export const LINK_MESSAGES: Record<string, string> = {
  name: 'Type a first name, letters only.',
  room: 'Pick one of the three rooms.',
  pick: 'Pick an answer, or type a question.',
  empty: 'Type your question first.',
  too_long: 'Keep your question under 500 characters.',
  limit: 'That is as many questions as one person can ask here.',
  link_limit: 'This link has had as many questions as it allows.',
  full: 'This link has had as many visitors as it allows.',
  question: 'Pick one of the answers shown.',
  time: 'Pick one of the times shown.',
  contact: 'Type a phone number or a handle, up to 80 characters.',
  not_offered: 'There is no call to say yes to.',
  noanswer: "I don't have an answer to that one.",
  woke: 'I passed this on right away. Any reply will show here.',
  changed: 'Your answers are updated. The plan above is the latest.',
  same: 'Nothing changed. Your answers are the same as before.',
};
