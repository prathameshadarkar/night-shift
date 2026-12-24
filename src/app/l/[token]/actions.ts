'use server';

// What a visitor can do on the link page. Every action finds the visitor from the
// random key in their own cookie, so nobody can act as anyone else. The limits,
// the expiry and the off switch are all checked on the server.
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { app, mutate } from '@/server/app';
import { VISITOR_COOKIE, visitorCookiePath } from '@/server/links/cookie';
import { changeAnswers, FriendsError } from '@/server/friends/engine';
import { acceptCall, askOnLink, deleteVisitor, LinkError, linkByToken, saveAnswer, startVisit, visitorByKey } from '@/server/links/engine';

/** The link's own page. A token that is not shaped like one goes to the front page and nowhere else. */
function page(token: string, query = ''): string {
  return /^[A-Za-z0-9_-]{20,80}$/.test(token) ? `/l/${token}${query}` : '/';
}

async function me(token: string): Promise<string | null> {
  const a = await app();
  const link = await linkByToken(a.db, token);
  if (!link) return null;
  const visitor = await visitorByKey(a.db, link, (await cookies()).get(VISITOR_COOKIE)?.value);
  return visitor?.id ?? null;
}

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}

/** Runs a step and turns a refusal into a fixed message code. Anything else is a real error. */
async function attempt(run: () => Promise<string>): Promise<string> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof LinkError) return `?e=${err.code}`;
    throw err;
  }
}

export async function startAction(token: string, form: FormData): Promise<void> {
  if (await me(token)) redirect(page(token));
  const query = await attempt(async () => {
    const { key } = await mutate((a) => startVisit(a.ctx, token, { firstName: text(form, 'name'), room: text(form, 'room'), tz: text(form, 'tz') || null }));
    const https = ((await headers()).get('x-forwarded-proto') ?? '').split(',')[0].trim() === 'https';
    (await cookies()).set(VISITOR_COOKIE, key, { httpOnly: true, sameSite: 'lax', secure: https, path: visitorCookiePath(token), maxAge: 60 * 60 * 24 * 30 });
    return '';
  });
  redirect(page(token, query));
}

/** "Next": saves the answer that was picked, and asks the question that was typed, if there is one. */
export async function nextAction(token: string, form: FormData): Promise<void> {
  const visitorId = await me(token);
  if (!visitorId) redirect(page(token));
  const answer = text(form, 'answer');
  const ask = text(form, 'ask').trim();
  const query = await attempt(async () => {
    if (!answer && !ask) throw new LinkError('pick', 'Pick an answer, or type a question.');
    let note = '';
    if (ask) {
      const r = await mutate((a) => askOnLink(a.ctx, visitorId, ask));
      if (r.blocked) return '';
      if (!r.reply) note = r.woke ? '?n=woke' : '?n=noanswer';
    }
    if (answer) await mutate((a) => saveAnswer(a.ctx, visitorId, text(form, 'question'), answer));
    return note;
  });
  redirect(page(token, query));
}

export async function askAction(token: string, form: FormData): Promise<void> {
  const visitorId = await me(token);
  if (!visitorId) redirect(page(token));
  const query = await attempt(async () => {
    const r = await mutate((a) => askOnLink(a.ctx, visitorId, text(form, 'ask')));
    return !r.reply && !r.blocked ? (r.woke ? '?n=woke' : '?n=noanswer') : '';
  });
  redirect(page(token, query));
}

export async function acceptAction(token: string, form: FormData): Promise<void> {
  const visitorId = await me(token);
  if (!visitorId) redirect(page(token));
  const query = await attempt(async () => {
    await mutate((a) => acceptCall(a.ctx, visitorId, { time: text(form, 'time'), contact: text(form, 'contact') }));
    return '';
  });
  redirect(page(token, query));
}

/**
 * On a friends link, someone who already answered can change their mind ("I can't
 * make it after all"). All their answers are saved together, as one change.
 */
export async function changeAction(token: string, form: FormData): Promise<void> {
  const visitorId = await me(token);
  if (!visitorId) redirect(page(token));
  const changes: Record<string, string> = {};
  for (const [name, value] of form.entries()) if (name.startsWith('q_') && typeof value === 'string') changes[name.slice(2, 42)] = value;
  let query = '';
  try {
    const { changed } = await mutate((a) => changeAnswers(a.ctx, visitorId, changes));
    query = changed > 0 ? '?n=changed' : '?n=same';
  } catch (err) {
    if (!(err instanceof FriendsError)) throw err;
    // A closed link shows its own closed page. Anything else is a wrong answer.
    query = err.code === 'question' ? '?e=question' : '';
  }
  redirect(page(token, query));
}

/** "Delete my answers". Works even when the link is switched off or has expired. */
export async function deleteAction(token: string): Promise<void> {
  const visitorId = await me(token);
  if (visitorId) await mutate((a) => deleteVisitor(a.ctx, visitorId));
  (await cookies()).set(VISITOR_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: visitorCookiePath(token), maxAge: 0 });
  redirect(page(token, '?n=deleted'));
}
