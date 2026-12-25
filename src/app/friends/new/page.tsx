// A plan with friends ("who can meet me at the airport?"). Not one of the designed
// screens, so it is built from the same parts as "Find roommates". The student
// says what she wants sorted out, what I may tell friends who ask, and whether I
// may settle it. She gets one link and shares it herself. Once a link exists this
// screen shows it, with its off switch.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { IS_PHONE_APP, PhoneLinkNote } from '@/components/PhoneApp';
import { ShareButton } from '@/app/roommates/new/ShareButton';
import styles from '@/app/roommates/new/new.module.css';
import { app } from '@/server/app';
import { friendsSetupView } from '@/server/friends/engine';
import { makeFriendsLinkAction, switchFriendsLinkAction } from '../actions';

export const metadata: Metadata = { title: 'Plan with friends' };

const MESSAGES: Record<string, string> = {
  empty: 'Say what you want sorted out first.',
  too_long: 'Keep each answer short: a few sentences for the plan, one line for each detail.',
  exists: 'You already have a link for this. Switch it off before making another.',
  stopped: 'Stop everything is on. Turn it back on from the Tonight screen first.',
  locked: 'That looks like a passport, ID, card or bank number. Night Shift never stores those.',
  not_found: 'That kind of job does not run on a friends link.',
};

const FONT = "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif";

const field = { minHeight: 48, borderRadius: 14, border: '1.5px solid #6F9196', background: '#0F2A30', color: '#F2F7F5', fontSize: 16, fontWeight: 600, padding: '0 12px', width: '100%', fontFamily: FONT } as const;

export default async function FriendsNewPage({ searchParams }: { searchParams: Promise<{ e?: string; goal?: string; playbook?: string }> }) {
  const { e, goal, playbook } = await searchParams;
  const playbookId = typeof playbook === 'string' && /^[a-z0-9-]{1,40}$/.test(playbook) ? playbook : '';
  const a = await app();
  // Words typed on the handoff screen arrive here, so they don't have to be typed again.
  const typed = typeof goal === 'string' ? goal.slice(0, 600).trim() : '';
  const view = playbookId ? await friendsSetupView(a.db, a.student.id, playbookId, a.now, typed).catch(() => null) : null;
  if (!view) notFound();
  const problem = e ? MESSAGES[e] : undefined;

  if (view.existing) {
    const x = view.existing;
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
    const proto = (h.get('x-forwarded-proto') ?? 'http').split(',')[0].trim();
    const url = `${proto}://${host}/l/${x.token}`;
    const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${x.shareText} ${url}`)}`;
    return (
      <Screen tone="night" minHeight={900} name="friends-new">
        <BackHeader href="/tonight" title="Your link for friends" />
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
            <div data-testid="link-summary">
              <strong>{x.summary}</strong>
            </div>
            {x.note ? <div data-testid="link-note">{x.note}</div> : null}
            <div style={{ color: '#C6D8D8' }}>
              {x.tapped === 0 ? '' : x.tapped === 1 ? 'One person has tapped it. ' : `${x.tapped} people have tapped it. `}It stays open until {x.openUntil}. Answers are deleted {x.deleteAfterDays} days after each person starts.
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <form action={switchFriendsLinkAction.bind(null, view.playbookId, x.jobId, x.state !== 'off')} style={{ display: 'flex', flexDirection: 'column' }}>
              <button type="submit" className="btn btn-ghost-night" disabled={x.state === 'expired'}>
                {x.state === 'off' ? 'Switch it back on' : 'Switch it off'}
              </button>
            </form>
            <Link href={`/friends/${x.jobId}`} className="btn btn-sky">
              See who answered
            </Link>
          </div>
        </div>
      </Screen>
    );
  }

  const missing = view.shareable.filter((f) => !f.value);
  const saved = view.shareable.filter((f) => f.value);
  return (
    <Screen tone="night" minHeight={900} name="friends-new">
      <BackHeader href="/handoff" title={view.name} />
      <p style={{ margin: '6px 16px 0', fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>Say what you want sorted out. I ask every friend who taps your link the same questions, and settle it only as far as you allow.</p>
      <form action={makeFriendsLinkAction.bind(null, view.playbookId)} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }} className="on-light">
          <label htmlFor="goal" style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
            What should I sort out? Say the day, like &quot;on August 12&quot;.
          </label>
          <textarea id="goal" name="goal" rows={3} maxLength={600} defaultValue={typed || view.defaultGoal} style={{ border: 0, padding: 0, resize: 'none', background: 'transparent', color: '#0F2A30', fontFamily: FONT, fontWeight: 500, fontSize: 19, lineHeight: 1.4, width: '100%' }} />
        </div>
        {problem ? (
          <p role="alert" className="notice" style={{ margin: 0, background: '#FFF6D6', color: '#0F2A30', fontWeight: 600 }}>
            {problem}
          </p>
        ) : null}

        <section aria-labelledby="asks-heading" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="asks-heading" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            What I will ask everyone
          </h2>
          <ol style={{ margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 16, lineHeight: 1.42 }}>
            {view.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>The day is taken from what you write above when you make the link.</p>
        </section>

        {saved.length > 0 || missing.length > 0 ? (
          <fieldset className={styles.group}>
            <legend>What I may tell friends who ask</legend>
            {saved.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {saved.map((f) => (
                  <label key={f.key} className={`${styles.choice} ${styles.share}`}>
                    <input type="checkbox" name="share" value={f.key} defaultChecked />
                    <span>
                      {f.label}: {f.value}
                    </span>
                  </label>
                ))}
              </div>
            ) : null}
            {missing.map((f) => (
              <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor={`fact_${f.key}`} style={{ fontSize: 15, fontWeight: 600 }}>
                  {f.label} (leave empty to keep it out)
                </label>
                <input id={`fact_${f.key}`} name={`fact_${f.key}`} type="text" maxLength={160} autoComplete="off" style={field} />
              </div>
            ))}
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>Anything you type here is saved with your facts, where you can change or delete it.</p>
          </fieldset>
        ) : null}

        <fieldset className={styles.group}>
          <legend>What I may decide</legend>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 16, lineHeight: 1.42, minHeight: 44 }}>
            <input type="radio" name="decide" value="yes" defaultChecked style={{ width: 22, height: 22, margin: '1px 0 0', flex: 'none' }} />
            <span>Settle on the first friend who says yes. If they drop out, move to another friend who already said yes, and tell everyone on the page.</span>
          </label>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 16, lineHeight: 1.42, minHeight: 44 }}>
            <input type="radio" name="decide" value="no" style={{ width: 22, height: 22, margin: '1px 0 0', flex: 'none' }} />
            <span>Settle nothing. Just tell me who said yes.</span>
          </label>
        </fieldset>

        {view.privateFact ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {view.privateFact.value ? (
              <p style={{ margin: 0, fontSize: 16, lineHeight: 1.42 }}>
                <strong>{view.privateFact.label}:</strong> {view.privateFact.value}
              </p>
            ) : (
              <>
                <label htmlFor={`fact_${view.privateFact.key}`} style={{ fontSize: 17, fontWeight: 700 }}>
                  {view.privateFact.label} (you can add them later)
                </label>
                <input id={`fact_${view.privateFact.key}`} name={`fact_${view.privateFact.key}`} type="text" maxLength={160} autoComplete="off" style={field} />
              </>
            )}
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>
              These stay private. They are never shown on the shared page and never go to the group. They go only to the one friend who is meeting you, on that friend&apos;s own page, and only when you press the button yourself.
            </p>
          </div>
        ) : null}

        <div style={{ borderRadius: 16, background: '#193A41', padding: '14px 16px', fontSize: 15, lineHeight: 1.45 }}>
          <strong>Always private.</strong> I never share your phone number or where you are staying, I never agree to pay for anything, and nobody pays or sends ID through the link.
        </div>

        <button type="submit" className="btn btn-sky">
          Make my link
        </button>
      </form>
    </Screen>
  );
}
