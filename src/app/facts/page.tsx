import type { Metadata } from 'next';
import { BackHeader, Screen } from '@/components/Screen';
import { formatTime, formatWeekday } from '@/core/time';
import { app } from '@/server/app';
import { assistantLine, limitsView, listFacts } from '@/server/facts';
import { DeleteEverything, FactsEditor, SettingsForm } from './FactsScreen';

export const metadata: Metadata = { title: 'My facts and limits' };

const h2 = { margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const card = { background: '#EEF5F5', borderRadius: 18, padding: '15px 16px' } as const;
const muted = { fontSize: 14, lineHeight: 1.45, color: '#4C6569' } as const;

// Screen 15: My facts and limits. Not designed yet, so it is built from the same parts as the
// morning report and the bank finder. Everything the app has saved can be seen, changed and deleted here.
export default async function FactsPage() {
  const a = await app();
  const s = a.student;
  const facts = await listFacts(a.db, s.id);
  const limits = limitsView();
  const here = `${formatTime(a.now, s.home_tz)} on ${formatWeekday(a.now, s.home_tz)}`;
  const there = `${formatTime(a.now, s.their_tz)} on ${formatWeekday(a.now, s.their_tz)}`;
  return (
    <Screen tone="day" minHeight={900} name="facts">
      <BackHeader href="/" title="My facts and limits" />
      <div style={{ padding: '14px 16px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#4C6569' }}>Everything I have saved about you is on this page. You can change or delete any of it. I use a fact in a job only when you switch it on for that job.</p>

        <div role="note" style={{ background: '#FFF6D6', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.45 }}>
          <strong>This is a simulation.</strong> The student and her facts are invented, and there is no sign-in yet, so anyone who can open this app can see this page.
        </div>

        <section aria-labelledby="facts-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="facts-heading" style={h2}>
            What I know about you
          </h2>
          <FactsEditor facts={facts} />
        </section>

        <section aria-labelledby="you-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="you-heading" style={h2}>
            About you
          </h2>
          <SettingsForm
            initial={{ firstName: s.first_name, pronoun: s.subject_pronoun, homeCity: s.home_city, homeTz: s.home_tz, theirCity: s.their_city, theirTz: s.their_tz, wakeTime: s.wake_time, checkinTime: s.checkin_time }}
            nowHere={here}
            nowThere={there}
            line={assistantLine(s.first_name, s.subject_pronoun)}
          />
        </section>

        <section aria-labelledby="limits-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="limits-heading" style={h2}>
            Limits that always apply
          </h2>
          <p style={{ ...muted, margin: 0 }}>These hold in every job, whatever a message says and whatever you approve.</p>
          <ul style={{ ...card, margin: 0, paddingLeft: 34, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 15, lineHeight: 1.45 }}>
            {limits.always.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <h3 style={{ margin: '6px 0 0', fontSize: 17, fontWeight: 700 }}>For each kind of job</h3>
          {limits.playbooks.map((p) => (
            <details key={p.id} data-playbook={p.id} style={{ ...card, padding: 0 }}>
              <summary style={{ cursor: 'pointer', padding: '13px 16px', fontSize: 16, fontWeight: 700, minHeight: 48 }}>{p.name}</summary>
              <div style={{ padding: '0 16px 15px', display: 'flex', flexDirection: 'column', gap: 10, fontSize: 15, lineHeight: 1.45 }}>
                <div>
                  <div style={{ color: '#4C6569' }}>I always ask you first about</div>
                  {p.asksFirst.length === 0 ? (
                    <div>Nothing extra. The limits you set for the job decide.</div>
                  ) : (
                    <ul style={{ margin: '2px 0 0', paddingLeft: 20 }}>
                      {p.asksFirst.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <div style={{ color: '#4C6569' }}>In this kind of job I never</div>
                  {p.never.length === 0 ? (
                    <div>Nothing beyond the list above.</div>
                  ) : (
                    <ul style={{ margin: '2px 0 0', paddingLeft: 20 }}>
                      {p.never.map((t) => (
                        <li key={t}>{t.replace(/^Never\s+/i, '').replace(/^./, (c) => c.toUpperCase())}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {p.notes.map((n) => (
                  <div key={n}>{n}</div>
                ))}
              </div>
            </details>
          ))}
        </section>

        <section aria-labelledby="delete-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="delete-heading" style={h2}>
            Delete everything
          </h2>
          <DeleteEverything />
        </section>
      </div>
    </Screen>
  );
}
