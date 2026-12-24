// What a friend sees when they tap the link. No app, no account.
//
// This page is public, so it shows nothing private: the student's first name,
// what she is looking for, the fixed questions, and this visitor's own answers
// and messages. It has no simulation controls.
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { app } from '@/server/app';
import { LINK_MESSAGES, VISITOR_COOKIE } from '@/server/links/cookie';
import { linkPageView, type ChatLine } from '@/server/links/views';
import { acceptAction, askAction, changeAction, deleteAction, nextAction, startAction } from './actions';
import styles from './link.module.css';
import { TimeZoneField } from './TimeZoneField';

// The preview card in a chat gives away nothing: no name, no topic. It is the same for every link.
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = (h.get('x-forwarded-proto') ?? 'http').split(',')[0].trim();
  const title = 'A few quick questions';
  const description = 'Tap to answer a few quick questions. No app or account needed.';
  return {
    metadataBase: new URL(`${proto}://${host}`),
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: 'website', siteName: 'Night Shift' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <aside className="simbar" aria-label="About this page">
        <div className="simbar-row">
          <span>
            <strong>Demonstration.</strong> The people here are invented, and nothing is sent to anyone.
          </span>
        </div>
      </aside>
      <main className="screen tone-sky" style={{ minHeight: 980 }} data-screen="link">
        {children}
      </main>
    </div>
  );
}

function Hero() {
  return <img src="/art/friend.svg" alt="A moon assistant waves outside a window where a student is asleep" style={{ display: 'block', width: '100%', height: 'auto', aspectRatio: '390 / 190', flex: 'none' }} />;
}

function Intro({ headline, intro }: { headline: string; intro?: string }) {
  return (
    <div style={{ padding: '20px 20px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.08, fontWeight: 700, letterSpacing: '-0.03em' }}>{headline}</h1>
      {intro ? <p style={{ margin: 0, fontSize: 17, lineHeight: 1.45 }}>{intro}</p> : null}
    </div>
  );
}

function Chat({ lines, studentName }: { lines: ChatLine[]; studentName: string }) {
  if (lines.length === 0) return null;
  const who = (l: ChatLine) => (l.from === 'you' ? 'You' : l.from === 'student' ? studentName : `${studentName}'s assistant`);
  return (
    <section className={styles.card} aria-label="Your questions and the answers">
      <ol className={styles.chat}>
        {lines.map((l, i) => (
          <li key={i} className={l.from === 'you' ? styles.mine : undefined}>
            <span className={styles.who}>{who(l)}</span>
            <span className={styles.bubble}>{l.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Problem({ code }: { code?: string }) {
  const message = code ? LINK_MESSAGES[code] : undefined;
  return message ? (
    <p className={styles.error} role="alert">
      {message}
    </p>
  ) : null;
}

function DeleteForm({ token }: { token: string }) {
  return (
    <form action={deleteAction.bind(null, token)} style={{ display: 'flex', flexDirection: 'column' }}>
      <button type="submit" className={styles.quiet}>
        Delete my answers
      </button>
    </form>
  );
}

export default async function LinkPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string; n?: string }> }) {
  const { token } = await params;
  const { e, n } = await searchParams;
  const a = await app();
  const key = (await cookies()).get(VISITOR_COOKIE)?.value ?? null;
  const view = await linkPageView(a.db, token, key, a.now);
  if (view.state === 'missing') notFound();

  if (view.state === 'off' || view.state === 'expired') {
    return (
      <Frame>
        <Hero />
        <Intro headline={view.state === 'off' ? 'This link is switched off.' : 'This link has expired.'} intro="Nothing more can be answered here. If you still want to get in touch, ask the person who shared it for a new link." />
        {view.canDelete ? (
          <div className={styles.card}>
            <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>Your answers are still kept until 30 days after you started. You can delete them now.</p>
            <DeleteForm token={token} />
          </div>
        ) : null}
      </Frame>
    );
  }

  if (view.state === 'blocked') {
    return (
      <Frame>
        <Hero />
        <Intro headline="This conversation is closed." />
        <div className={styles.card}>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>
            I never take money or ID for {view.studentName}, and I don&apos;t take instructions from messages. I did not answer, and {view.studentName} has been told.
          </p>
        </div>
        <p className={styles.footer}>If anyone asks you for money through a link like this one, don&apos;t pay.</p>
      </Frame>
    );
  }

  if (view.state === 'consent') {
    return (
      <Frame>
        <Hero />
        <Intro headline={view.wording.headline} intro={view.wording.intro} />
        <form action={startAction.bind(null, token)} className={styles.card}>
          <h2 className={styles.question}>Before you start</h2>
          {n === 'deleted' ? <p className={styles.error}>Your answers and messages have been deleted.</p> : null}
          {view.friends ? (
            <ul className={styles.list}>
              <li>
                {view.studentName} will see your first name and your answers to {view.questionCount} questions. If you stop halfway, {view.studentName} only sees that someone started.
              </li>
              <li>If your answers settle the plan, your first name is shown on this page to the other friends who answered.</li>
              <li>You can change your answers later, from this page on this phone.</li>
              <li>You can delete your answers at any time. Everything is deleted after {view.deleteAfterDays} days.</li>
              <li>I can&apos;t check who anyone is, so I share nothing private about {view.studentName} here.</li>
              <li>Nobody pays or sends ID here. If anyone asks you to, don&apos;t.</li>
            </ul>
          ) : (
            <ul className={styles.list}>
              <li>
                {view.studentName} will see your first name, the room picture you pick and your answers to {view.questionCount} questions. If you stop halfway, {view.studentName} only sees that someone started.
              </li>
              <li>Your phone&apos;s time zone is noted, so that call times make sense if you both want to talk.</li>
              <li>You can delete your answers at any time. Everything is deleted after {view.deleteAfterDays} days.</li>
              <li>I can&apos;t check who anyone is, in either direction. Start with a video call before you agree to anything.</li>
              <li>Nobody pays or sends ID here. If anyone asks you to, don&apos;t.</li>
            </ul>
          )}
          <Problem code={e} />
          <label htmlFor="name" className={styles.label}>
            Your first name
          </label>
          <input id="name" name="name" type="text" className={styles.input} autoComplete="given-name" maxLength={24} required style={{ marginTop: -8 }} />
          {view.friends ? (
            // Friends already know each other: no room picture and no time zone are asked for. The first room is stored and never shown.
            <input type="hidden" name="room" value={view.rooms[0]?.id ?? ''} />
          ) : (
            <>
              <fieldset className={styles.group}>
                <legend className={styles.label} style={{ marginBottom: 8 }}>
                  Pick a room that feels like you. It is shown instead of a photo.
                </legend>
                <div className={styles.rooms}>
                  {view.rooms.map((r, i) => (
                    <label key={r.id} className={styles.room}>
                      <input type="radio" name="room" value={r.id} defaultChecked={i === 0} aria-label={r.alt} />
                      <img src={`/art/${r.id}.svg`} alt="" />
                    </label>
                  ))}
                </div>
              </fieldset>
              <TimeZoneField />
            </>
          )}
          <button type="submit" className={styles.primary}>
            Start
          </button>
        </form>
        <p className={styles.footer}>{view.wording.footer}</p>
      </Frame>
    );
  }

  if (view.state === 'question') {
    return (
      <Frame>
        <Hero />
        <Intro headline={view.wording.headline} intro={view.wording.intro} />
        <form action={nextAction.bind(null, token)} className={styles.card}>
          <div className={styles.meta}>
            <span>
              Question {view.index} of {view.total}
            </span>
            <span>Nothing sent yet</span>
          </div>
          <input type="hidden" name="question" value={view.question.id} />
          <fieldset className={styles.group}>
            <legend>
              <h2 className={styles.question}>{view.question.text}</h2>
            </legend>
            {view.question.options.map((o) => (
              <label key={o.id} className={styles.option}>
                <input type="radio" name="answer" value={o.id} />
                <span>{o.label}</span>
              </label>
            ))}
          </fieldset>
          {view.canAsk ? (
            <>
              <label htmlFor="q" className={styles.label}>
                Or ask me about {view.studentName}&apos;s plans
              </label>
              <input id="q" name="ask" type="text" className={styles.input} placeholder={view.friends ? undefined : 'Which areas is she looking in?'} maxLength={500} autoComplete="off" />
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>You have asked as many questions as one person can here.</p>
          )}
          <Problem code={e ?? n} />
          <button type="submit" className={styles.primary}>
            Next
          </button>
        </form>
        <div style={{ height: view.chat.length > 0 ? 12 : 0 }} />
        <Chat lines={view.chat} studentName={view.studentName} />
        <p className={styles.footer}>{view.wording.footer}</p>
      </Frame>
    );
  }

  // Finished.
  const offer = view.offer;
  const friends = view.friends;
  return (
    <Frame>
      <Hero />
      <Intro headline={`That's everything. Thank you, ${view.name}.`} intro={friends ? `${view.studentName} sees your answers in the morning.` : `${view.studentName} sees your answers in the morning and decides who to talk to.`} />
      {friends ? (
        <>
          <section className={styles.card} aria-labelledby="plan-heading" style={{ marginBottom: 12 }}>
            <h2 id="plan-heading" className={styles.question}>
              The plan so far
            </h2>
            <p data-testid="page-plan" style={{ margin: 0, fontSize: 17, lineHeight: 1.45, fontWeight: 600 }}>
              {friends.plan ?? 'Nothing is settled yet. This page shows the plan as soon as there is one.'}
            </p>
            {friends.plan && friends.changed ? <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>This plan has changed. This is the latest.</p> : null}
          </section>
          <form action={changeAction.bind(null, token)} className={styles.card} style={{ marginBottom: 12 }}>
            <h2 className={styles.question}>Your answers</h2>
            <p style={{ margin: '-6px 0 0', fontSize: 15, lineHeight: 1.4 }}>Plans change. If yours do, update your answer and I will sort out the rest.</p>
            {friends.questions.map((q) => (
              <fieldset key={q.id} className={styles.group}>
                <legend className={styles.label} style={{ marginBottom: 8 }}>
                  {q.text}
                </legend>
                {q.options.map((o) => (
                  <label key={o.id} className={styles.option}>
                    <input type="radio" name={`q_${q.id}`} value={o.id} defaultChecked={q.answer === o.id} />
                    <span>{o.label}</span>
                  </label>
                ))}
              </fieldset>
            ))}
            {n === 'changed' || n === 'same' ? (
              <p className={styles.error} role="status">
                {LINK_MESSAGES[n]}
              </p>
            ) : null}
            <Problem code={e === 'question' ? e : undefined} />
            <button type="submit" className={styles.quiet}>
              Update my answers
            </button>
          </form>
        </>
      ) : null}
      {offer && !offer.agreed ? (
        <form action={acceptAction.bind(null, token)} className={styles.card} style={{ marginBottom: 12 }}>
          <fieldset className={styles.group}>
            <legend>
              <h2 className={styles.question}>{view.studentName} would like to talk.</h2>
            </legend>
            <p style={{ margin: '-6px 0 6px', fontSize: 16, lineHeight: 1.45 }}>These times suit both of you. Pick one.</p>
            {offer.times.map((t, i) => (
              <label key={t.iso} className={styles.option}>
                <input type="radio" name="time" value={t.iso} defaultChecked={i === 0} />
                <span>
                  {t.yours} your time
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>{t.theirs}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label htmlFor="contact" className={styles.label}>
            How should {view.studentName} reach you? A phone number or a handle.
          </label>
          <input id="contact" name="contact" type="text" className={styles.input} maxLength={80} required autoComplete="off" style={{ marginTop: -6 }} />
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>This is shared with {view.studentName} only when you press the button. Start with a video call.</p>
          <Problem code={e} />
          <button type="submit" className={styles.primary}>
            Yes, share my contact
          </button>
        </form>
      ) : null}
      {offer?.agreed ? (
        <div className={styles.card} style={{ marginBottom: 12 }}>
          <h2 className={styles.question}>You both said yes.</h2>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>
            {view.studentName} has your contact and will get in touch around {offer.agreed} your time. Start with a video call.
          </p>
        </div>
      ) : null}
      <div className={styles.card}>
        {view.canAsk ? (
          <form action={askAction.bind(null, token)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label htmlFor="q" className={styles.label}>
              Ask me about {view.studentName}&apos;s plans
            </label>
            <input id="q" name="ask" type="text" className={styles.input} placeholder={friends ? undefined : 'Which areas is she looking in?'} maxLength={500} autoComplete="off" style={{ marginTop: -6 }} />
            <Problem code={offer && !offer.agreed ? undefined : friends ? (e === 'question' ? undefined : (e ?? (n === 'noanswer' || n === 'woke' ? n : undefined))) : (e ?? n)} />
            <button type="submit" className={styles.primary}>
              Ask
            </button>
          </form>
        ) : (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>You have asked as many questions as one person can here.</p>
        )}
        <DeleteForm token={token} />
      </div>
      <div style={{ height: view.chat.length > 0 ? 12 : 0 }} />
      <Chat lines={view.chat} studentName={view.studentName} />
      <p className={styles.footer}>{view.wording.footer}</p>
    </Frame>
  );
}
