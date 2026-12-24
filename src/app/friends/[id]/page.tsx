// What came of a plan with friends: who said yes, what I settled inside the
// student's limits, what changed overnight and why, and a message she can post back
// in the chat herself. Her private details leave only from the button on this screen.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { findJob } from '@/server/engine/store';
import { friendsResultView } from '@/server/friends/engine';
import { answerFriendAction, sendPrivateFactAction, settleAgainAction } from '../actions';
import { ShareText } from '../ShareText';

export const metadata: Metadata = { title: 'Plan with friends' };

const MESSAGES: Record<string, string> = {
  empty: 'Write your answer first.',
  too_long: 'Keep your answer under 1,000 characters.',
  not_found: 'That is no longer open.',
  nobody: 'Nobody has been chosen yet, so there is nobody to send that to.',
  no_fact: 'You have not saved those details yet. Add them on the Facts screen first.',
  locked: 'That was not sent. It looked like it had a passport, ID, card or bank number in it, and those never go out.',
  not_sent: 'That was not sent. The safety check stopped it.',
};

const FONT = "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif";
const card = { background: '#EEF5F5', borderRadius: 18, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 } as const;
const h2 = { margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const body = { margin: 0, fontSize: 16, lineHeight: 1.45 } as const;
const inkButton = { minHeight: 46, borderRadius: 12, border: 0, background: '#0F2A30', color: '#FFFFFF', fontFamily: FONT, fontWeight: 700, fontSize: 16 } as const;
const lineButton = { minHeight: 46, borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', fontFamily: FONT, fontWeight: 700, fontSize: 16 } as const;

const STATE: Record<string, string> = { started: 'Started, not finished', blocked: 'Closed by the safety check' };

export default async function FriendsResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const { id } = await params;
  const { e } = await searchParams;
  const a = await app();
  const job = await findJob(a.db, id);
  if (!job || job.student_id !== a.student.id) notFound();
  const view = await friendsResultView(a.db, id, a.now);
  if (!view) notFound();
  const problem = e ? MESSAGES[e] : undefined;
  const pf = view.privateFact;
  const whatsapp = view.postBack ? `https://wa.me/?text=${encodeURIComponent(view.postBack)}` : '';

  return (
    <Screen tone="day" minHeight={1000} name="friends-result">
      <BackHeader href="/" title={view.title} />
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {problem ? (
          <p role="alert" style={{ margin: 0, background: '#FFF6D6', borderRadius: 14, padding: '12px 14px', fontSize: 15, lineHeight: 1.42, fontWeight: 600 }}>
            {problem}
          </p>
        ) : null}

        <section aria-labelledby="plan-heading" style={{ ...card, background: '#BFE6F2' }}>
          <h2 id="plan-heading" style={h2}>
            The plan
          </h2>
          <p data-testid="plan" style={{ ...body, fontSize: 18, fontWeight: 600 }}>
            {view.plan ?? (view.decide ? 'Nothing is settled yet.' : 'I have not settled anything, as you asked. Below is who said yes.')}
          </p>
          {view.plan ? <p style={{ ...body, fontSize: 15 }}>I settled this inside your limits, from the friends who said yes. The same plan, with first names only, is on the page every friend sees.</p> : null}
        </section>

        {view.needsYou ? (
          <div style={{ background: '#FF9B7D', borderRadius: 18, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p data-testid="needs-you" style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>
              <strong>This needs you.</strong> {view.needsYou}
            </p>
            {view.stopped ? (
              <form action={settleAgainAction.bind(null, id)} style={{ display: 'flex', flexDirection: 'column' }}>
                <button type="submit" style={inkButton}>
                  Settle it again from who says yes now
                </button>
              </form>
            ) : view.open ? (
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>Your link is still open. I settle on the next friend who says yes.</p>
            ) : null}
            {view.saved.some((x) => x.urgent) ? <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>The message is below, with a box to answer in your own words.</p> : null}
          </div>
        ) : null}

        {view.changes.length > 0 ? (
          <section aria-labelledby="changes-heading" style={card}>
            <h2 id="changes-heading" style={h2}>
              What changed, and why
            </h2>
            <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {view.changes.map((c, i) => (
                <li key={i} style={{ fontSize: 15, lineHeight: 1.45 }}>
                  <strong>{c.at}.</strong> {c.reason}
                </li>
              ))}
            </ol>
            <p style={{ ...body, fontSize: 15, color: '#4C6569' }}>I did not wake you for {view.changes.length === 1 ? 'this' : 'these'}. I change the plan at most three times a night.</p>
          </section>
        ) : null}

        {pf ? (
          <section aria-labelledby="private-heading" style={card}>
            <h2 id="private-heading" style={h2}>
              Your {pf.label}
            </h2>
            {pf.chosenHasThem ? (
              <p data-testid="private-state" style={body}>
                <strong>You sent them to {pf.chosen}.</strong> {pf.alsoHave.length === 0 ? `Only ${pf.chosen} can see them. They are not shown to anyone else on the link.` : `${pf.chosen} can see them on their own page.`}
              </p>
            ) : !pf.chosen ? (
              <p data-testid="private-state" style={body}>
                {pf.alsoHave.length === 0 ? 'Nobody is chosen right now, so they stay with you.' : 'Nobody is chosen right now.'} I never send them on my own.
              </p>
            ) : !pf.saved ? (
              <p data-testid="private-state" style={body}>
                You have not saved your {pf.label} yet. <Link href="/facts">Add them on the Facts screen</Link>, then come back to send them to {pf.chosen}.
              </p>
            ) : (
              <form action={sendPrivateFactAction.bind(null, id)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p data-testid="private-state" style={body}>
                  {pf.alsoHave.length === 0 ? 'They have not gone to anyone.' : `${pf.chosen} has not been sent them.`} Only {pf.chosen} will get them, and only if you press this button. I never send them on my own.
                </p>
                <p style={{ ...body, fontSize: 15, color: '#4C6569' }}>
                  I can&apos;t check that the person who typed &quot;{pf.chosen}&quot; on the link really is {pf.chosen}. If you are not sure, send them in a private message instead.
                </p>
                <button type="submit" style={inkButton}>
                  Send {pf.chosen} my {pf.label}
                </button>
              </form>
            )}
            {pf.alsoHave.length > 0 ? (
              <p data-testid="private-also" style={body}>
                <strong>
                  {pf.alsoHave.join(' and ')} already {pf.alsoHave.length === 1 ? 'has' : 'have'} them.
                </strong>{' '}
                You sent them before the plan changed, and they can&apos;t be taken back.
              </p>
            ) : null}
          </section>
        ) : null}

        {view.postBack ? (
          <section aria-labelledby="post-heading" style={card}>
            <h2 id="post-heading" style={h2}>
              A message for the chat
            </h2>
            <p data-testid="post-back" style={{ ...body, background: '#FFFFFF', borderRadius: 12, padding: '10px 12px' }}>
              {view.postBack}
            </p>
            <ShareText text={view.postBack} whatsapp={whatsapp} label="Share this message" />
            <a href={whatsapp} className="btn btn-ghost-day" rel="noopener noreferrer" target="_blank">
              Open WhatsApp instead
            </a>
            <p style={{ ...body, fontSize: 15, color: '#4C6569' }}>You choose the chat and press send. I never post in the chat myself.</p>
          </section>
        ) : null}

        <section aria-labelledby="friends-heading" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          <h2 id="friends-heading" style={h2}>
            Who answered
          </h2>
          {view.friends.length === 0 ? <p style={{ ...body, ...card }}>{view.link.state === 'open' ? 'Nobody has tapped your link yet.' : 'Nobody tapped your link.'}</p> : null}
          {view.friends.map((f) => (
            <article key={f.id} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{f.name}</h3>
                {f.chosenFor.length > 0 ? <span style={{ fontSize: 14, fontWeight: 700, background: '#0F2A30', color: '#FFFFFF', borderRadius: 999, padding: '4px 10px' }}>In the plan: {f.chosenFor.join(', ')}</span> : null}
              </div>
              {f.state === 'finished' ? (
                <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 15, lineHeight: 1.45 }}>
                  {f.answers.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p style={{ ...body, fontSize: 15, color: '#4C6569' }}>{STATE[f.state]}</p>
              )}
            </article>
          ))}
        </section>

        {view.saved.length > 0 ? (
          <section aria-labelledby="saved-heading" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
            <h2 id="saved-heading" style={h2}>
              {view.saved.some((x) => x.urgent) ? 'Messages waiting for you' : 'Questions I saved for you'}
            </h2>
            {view.saved.map((s) => (
              <form key={s.id} action={answerFriendAction.bind(null, id, s.id)} style={card}>
                <p data-testid={s.urgent ? 'urgent-message' : undefined} style={{ ...body, fontSize: 15 }}>
                  <strong>{s.urgent ? `${s.name} wrote, and I woke you for it:` : `${s.name} asked:`}</strong> {s.asked}
                </p>
                <label htmlFor={`answer-${s.id}`} style={{ fontSize: 15, fontWeight: 600 }}>
                  Your answer to {s.name}, in your own words
                </label>
                <textarea
                  id={`answer-${s.id}`}
                  name="answer"
                  rows={2}
                  maxLength={1000}
                  required
                  style={{ borderRadius: 12, border: '1.5px solid #6F8A8E', padding: '10px 12px', fontSize: 16, lineHeight: 1.4, color: '#0F2A30', background: '#FFFFFF', resize: 'vertical', width: '100%', fontFamily: FONT }}
                />
                <button type="submit" style={lineButton}>
                  Send to {s.name}
                </button>
              </form>
            ))}
          </section>
        ) : null}

        <p style={{ margin: '4px 4px 0', fontSize: 15, lineHeight: 1.45, color: '#4C6569' }}>
          {view.link.state === 'open' ? 'Your link is still open.' : view.link.state === 'off' ? 'Your link is switched off.' : 'Your link has expired.'}{' '}
          <Link href={`/friends/new?playbook=${view.playbookId}`} style={{ color: '#0F2A30', fontWeight: 600 }}>
            See the link and its off switch
          </Link>
        </p>
      </div>
    </Screen>
  );
}
