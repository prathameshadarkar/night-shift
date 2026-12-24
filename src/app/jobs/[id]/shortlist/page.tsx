// The roommate shortlist. Who fits, why, and what doesn't match, in plain words.
// No scores and no ranking: people who fit are listed in the order they finished.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { findJob } from '@/server/engine/store';
import { linkForJob } from '@/server/links/engine';
import { shortlistView, type ShortlistCard } from '@/server/links/views';
import { answerSavedAction, offerCallAction } from './actions';

export const metadata: Metadata = { title: 'Roommate shortlist' };

const ROOM_ALT: Record<string, string> = {
  'room-plants': 'They picked the room with plants and an armchair',
  'room-music': 'They picked the room with a guitar and a record player',
  'room-bike': 'They picked the room with a bicycle and a desk',
};

const MESSAGES: Record<string, string> = {
  empty: 'Write your answer first.',
  too_long: 'Keep your answer under 1,000 characters.',
  not_found: 'That is no longer open.',
  not_finished: 'You can only offer a call to someone who finished the questions.',
  locked: 'That was not sent. It looked like it had a passport, ID, card or bank number in it, and those never go out.',
  not_sent: 'That was not sent. The safety check stopped it.',
};

const FONT = "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif";

function Card({ jobId, card }: { jobId: string; card: ShortlistCard }) {
  return (
    <article style={{ background: '#EEF5F5', borderRadius: 18, overflow: 'hidden' }}>
      <img src={`/art/${card.room}.svg`} alt={ROOM_ALT[card.room] ?? ''} style={{ display: 'block', width: '100%', height: 100, objectFit: 'cover' }} />
      <div style={{ padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{card.name}</h2>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{card.headline}</span>
        </div>
        <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {card.rows.map((r) => (
            <div key={r.label} style={{ display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: 10, fontSize: 15, lineHeight: 1.4 }}>
              <dt style={{ color: '#4C6569' }}>{r.label}</dt>
              <dd style={{ margin: 0, fontWeight: r.miss ? 700 : 600, color: r.miss ? '#A33A1B' : '#0F2A30' }}>{r.value}</dd>
            </div>
          ))}
        </dl>
        {card.call.state === 'none' ? (
          <form action={offerCallAction.bind(null, jobId, card.visitorId)} style={{ display: 'flex', flexDirection: 'column' }}>
            <button
              type="submit"
              aria-label={`${card.near ? 'Offer a call anyway' : 'Offer a call'} to ${card.name}`}
              style={
                card.near
                  ? { minHeight: 46, borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', fontFamily: FONT, fontWeight: 700, fontSize: 16 }
                  : { minHeight: 46, borderRadius: 12, border: 0, background: '#0F2A30', color: '#FFFFFF', fontFamily: FONT, fontWeight: 700, fontSize: 16 }
              }
            >
              {card.near ? 'Offer a call anyway' : 'Offer a call'}
            </button>
          </form>
        ) : card.call.state === 'offered' ? (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, background: '#FFFFFF', borderRadius: 12, padding: '10px 12px' }}>
            <strong>Call offered.</strong> {card.name} sees times that suit you both. You get their contact only if they say yes too.
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, background: '#FFFFFF', borderRadius: 12, padding: '10px 12px' }}>
            <strong>You both said yes.</strong> {card.call.when}. Reach {card.name} at <span style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{card.call.contact}</span>. Start with a video call.
          </p>
        )}
      </div>
    </article>
  );
}

export default async function ShortlistPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const { id } = await params;
  const { e } = await searchParams;
  const a = await app();
  const job = await findJob(a.db, id);
  if (!job || job.student_id !== a.student.id) notFound();
  // A plan with friends has no shortlist. It has its own screen: who said yes, and the plan.
  if ((await linkForJob(a.db, id))?.kind === 'friends') redirect(`/friends/${id}`);
  const view = await shortlistView(a.db, id, a.now);
  if (!view) notFound();
  const problem = e ? MESSAGES[e] : undefined;

  return (
    <Screen tone="day" minHeight={1236} name="shortlist">
      <BackHeader href="/" title={view.heading} />
      <p style={{ margin: '6px 20px 0', fontSize: 16, lineHeight: 1.45, color: '#4C6569' }}>
        {view.mustHaveLine} Each person picked a room to describe themselves. Contact details come after you both say yes.
      </p>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {problem ? (
          <p role="alert" style={{ margin: 0, background: '#FFF6D6', borderRadius: 14, padding: '12px 14px', fontSize: 15, lineHeight: 1.42, fontWeight: 600 }}>
            {problem}
          </p>
        ) : null}
        {view.cards.length === 0 ? (
          <p style={{ margin: 0, background: '#EEF5F5', borderRadius: 18, padding: '14px 16px', fontSize: 16, lineHeight: 1.45 }}>
            {view.tapped === 0 ? 'Nobody has tapped your link yet.' : 'Nobody who finished the questions fits all your must-haves, or all but one, yet.'}
          </p>
        ) : null}
        {view.cards.map((card) => (
          <Card key={card.visitorId} jobId={id} card={card} />
        ))}
        {view.blocked ? (
          <div style={{ background: '#FF9B7D', borderRadius: 18, padding: '14px 16px', fontSize: 15, lineHeight: 1.45 }}>
            <strong>{view.blocked.strong}</strong> {view.blocked.rest}
          </div>
        ) : null}
        <div style={{ padding: '0 4px', fontSize: 15, lineHeight: 1.45, color: '#4C6569' }}>{view.footnote}</div>

        {view.saved.length > 0 ? (
          <section aria-labelledby="saved-heading" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            <h2 id="saved-heading" style={{ margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>
              Questions I saved for you
            </h2>
            {view.saved.map((s) => (
              <form key={s.id} action={answerSavedAction.bind(null, id, s.id)} style={{ background: '#EEF5F5', borderRadius: 18, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42 }}>
                  <strong>{s.name} asked:</strong> {s.asked}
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
                <button type="submit" style={{ minHeight: 46, borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', fontFamily: FONT, fontWeight: 700, fontSize: 16 }}>
                  Send to {s.name}
                </button>
              </form>
            ))}
          </section>
        ) : null}

        {view.link !== 'open' ? (
          <p style={{ margin: '4px 4px 0', fontSize: 15, lineHeight: 1.45, color: '#4C6569' }}>
            {view.link === 'off' ? 'Your link is switched off.' : 'Your link has expired.'}{' '}
            <Link href="/roommates/new" style={{ color: '#0F2A30', fontWeight: 600 }}>
              See your link
            </Link>
          </p>
        ) : null}
      </div>
    </Screen>
  );
}
