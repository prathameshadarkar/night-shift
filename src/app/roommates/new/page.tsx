// "Find roommates": not one of the designed screens, so it is built from the same
// parts. The student says what matters and how much, gets one link, and shares it
// herself. Once a link exists this screen shows it, with its off switch.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { declineText, type ProtectedCategory } from '@/core/roommates/protected';
import { BackHeader, Screen } from '@/components/Screen';
import { IS_PHONE_APP, PhoneLinkNote } from '@/components/PhoneApp';
import { app } from '@/server/app';
import { setupView } from '@/server/links/views';
import { makeLinkAction, switchLinkAction } from './actions';
import styles from './new.module.css';
import { ShareButton } from './ShareButton';

export const metadata: Metadata = { title: 'Find roommates' };

const CATEGORIES: ProtectedCategory[] = ['religion', 'caste', 'race', 'nationality', 'disability', 'sexual orientation'];

const MESSAGES: Record<string, string> = {
  empty: 'Say what you are looking for first.',
  too_long: 'Keep it to a few sentences.',
  exists: 'You already have a roommate link. Switch it off before making another.',
  stopped: 'Stop everything is on. Turn it back on from the Tonight screen first.',
};

const WEIGHTS = [
  { id: 'must', label: 'Must have' },
  { id: 'nice', label: 'Nice to have' },
  { id: 'dont_mind', label: "Don't mind" },
] as const;

const FONT = "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif";

export default async function RoommatesNewPage({ searchParams }: { searchParams: Promise<{ e?: string; by?: string; goal?: string }> }) {
  const { e, by, goal } = await searchParams;
  // Words typed on the handoff screen arrive here, so they don't have to be typed again.
  const typed = typeof goal === 'string' ? goal.slice(0, 600).trim() : '';
  const a = await app();
  const view = await setupView(a.db, a.student.id, a.now);
  const category = CATEGORIES.find((c) => c === by);
  const problem = e === 'protected' ? declineText(category ? [{ category, term: '' }] : []) : e ? MESSAGES[e] : undefined;

  if (view.existing) {
    const x = view.existing;
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
    const proto = (h.get('x-forwarded-proto') ?? 'http').split(',')[0].trim();
    const url = `${proto}://${host}/l/${x.token}`;
    const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${x.shareText} ${url}`)}`;
    return (
      <Screen tone="night" minHeight={900} name="roommates-new">
        <BackHeader href="/tonight" title="Your roommate link" />
        <p style={{ margin: '6px 16px 0', fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>One link for the whole group chat. You press send. I ask everyone the same questions and answer theirs from what you approved.</p>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {problem ? (
            <p role="alert" className="notice" style={{ margin: 0, background: '#FFF6D6', color: '#0F2A30', fontWeight: 600 }}>
              {problem}
            </p>
          ) : null}
          <div style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }} className="on-light">
            <div style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>The message you will share</div>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.4, fontWeight: 500 }}>{x.shareText}</p>
            <label htmlFor="link-url" style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
              Your link
            </label>
            <input id="link-url" data-testid="link-url" type="text" readOnly value={url} style={{ minHeight: 44, borderRadius: 12, border: '1.5px solid #6F8A8E', padding: '0 12px', fontSize: 15, color: '#0F2A30', background: '#EEF5F5', width: '100%', fontFamily: FONT }} />
          </div>

          {x.state === 'open' && IS_PHONE_APP ? (
            <PhoneLinkNote token={x.token} />
          ) : x.state === 'open' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <ShareButton text={x.shareText} url={url} whatsapp={whatsapp} />
              <a href={whatsapp} className="btn btn-ghost-night" rel="noopener noreferrer" target="_blank">
                Open WhatsApp instead
              </a>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>
                Share opens your phone&apos;s share sheet with the message ready. You choose the chat and press send. If a friend types an answer in the chat instead of tapping the link, I can&apos;t see it.
              </p>
            </div>
          ) : (
            <p className="notice" style={{ margin: 0, background: '#193A41' }}>
              {x.state === 'off' ? 'This link is switched off. Nobody can answer or ask anything through it.' : 'This link has expired. Nobody can answer or ask anything through it.'}
            </p>
          )}

          <div style={{ borderRadius: 16, background: '#193A41', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.45 }}>
            <div>
              <strong>{x.summary}</strong>
            </div>
            <div style={{ color: '#C6D8D8' }}>
              {x.tapped === 0 ? '' : x.tapped === 1 ? 'One person has tapped it. ' : `${x.tapped} people have tapped it. `}It stays open until {x.openUntil}. Answers are deleted 30 days after each person starts.
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <form action={switchLinkAction.bind(null, x.jobId, x.state !== 'off')} style={{ display: 'flex', flexDirection: 'column' }}>
              <button type="submit" className="btn btn-ghost-night" disabled={x.state === 'expired'}>
                {x.state === 'off' ? 'Switch it back on' : 'Switch it off'}
              </button>
            </form>
            <Link href={`/jobs/${x.jobId}/shortlist`} className="btn btn-sky">
              See the shortlist
            </Link>
          </div>
        </div>
      </Screen>
    );
  }

  return (
    <Screen tone="night" minHeight={900} name="roommates-new">
      <BackHeader href="/handoff" title="Find roommates" />
      <p style={{ margin: '6px 16px 0', fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>Say what matters and how much. I ask everyone who taps your link the same questions, and leave the choice of person to you.</p>
      <form action={makeLinkAction} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }} className="on-light">
          <label htmlFor="goal" style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
            Who are you looking for?
          </label>
          <textarea id="goal" name="goal" rows={3} maxLength={600} defaultValue={typed || view.defaultGoal} style={{ border: 0, padding: 0, resize: 'none', background: 'transparent', color: '#0F2A30', fontFamily: FONT, fontWeight: 500, fontSize: 19, lineHeight: 1.4, width: '100%' }} />
        </div>
        {problem ? (
          <p role="alert" className="notice" style={{ margin: 0, background: '#FFF6D6', color: '#0F2A30', fontWeight: 600 }}>
            {problem}
          </p>
        ) : null}

        {view.questions.map((q) => (
          <fieldset key={q.id} className={styles.group}>
            <legend>{q.short}</legend>
            <label htmlFor={`pref_${q.id}`} className="sr-only">
              What you want for {q.short.toLowerCase()}
            </label>
            <select id={`pref_${q.id}`} name={`pref_${q.id}`} defaultValue={q.startPref} className={styles.select}>
              {q.prefs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <div className={styles.weights}>
              {WEIGHTS.map((w) => (
                <label key={w.id} className={styles.choice}>
                  <input type="radio" name={`weight_${q.id}`} value={w.id} defaultChecked={q.startWeight === w.id} aria-label={`${q.short}: ${w.label.toLowerCase()}`} />
                  <span>{w.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        {view.household.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="household" style={{ fontSize: 17, fontWeight: 700 }}>
              Household
            </label>
            <select id="household" name="household" defaultValue="" className={styles.select}>
              <option value="">No preference. I won&apos;t ask.</option>
              {view.household.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>I only ask about this if you choose it here. I never guess it.</p>
          </div>
        ) : null}

        <fieldset className={styles.group}>
          <legend>What I may tell people who ask</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {view.facts.map((f) => (
              <label key={f.key} className={`${styles.choice} ${styles.share}`}>
                <input type="checkbox" name="share" value={f.key} defaultChecked />
                <span>{f.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div style={{ borderRadius: 16, background: '#193A41', padding: '14px 16px', fontSize: 15, lineHeight: 1.45 }}>
          <strong>Always private.</strong> I never share your phone number, address or travel dates, and nobody pays or sends ID through the link. I never ask about, guess or filter by religion, caste, race, nationality, disability or sexual orientation.
        </div>

        <button type="submit" className="btn btn-sky">
          Make my link
        </button>
      </form>
    </Screen>
  );
}
