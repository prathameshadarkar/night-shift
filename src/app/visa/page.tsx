import type { Metadata } from 'next';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { DATE_KINDS } from '@/server/visa/dates';
import { FOLLOWED_PAGES } from '@/server/visa/pages';
import { visaView } from '@/server/visa/view';
import { ConsulatePicker, DateList, ExamplePlayer, StepList } from './VisaScreen';

export const metadata: Metadata = { title: 'Visa reminders' };

const h2 = { margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const card = { background: '#EEF5F5', borderRadius: 18, padding: '15px 16px' } as const;
const muted = { fontSize: 14, lineHeight: 1.45, color: '#4C6569', margin: 0 } as const;

// Screen 14: Visa alerts. Not designed yet, so it is built from the same parts as the morning
// report and the bank finder. Reminders only: no visa conversation, no forms, no advice, no slots.
export default async function VisaPage() {
  const a = await app();
  const v = await visaView(a.db, a.student, a.now);
  const typeLabel = v.watch ? (v.visaTypes.find((t) => t.id === v.watch!.visaType)?.label ?? v.watch.visaType) : '';
  return (
    <Screen tone="day" minHeight={900} name="visa">
      <BackHeader href="/" title="Visa reminders" />
      <div style={{ padding: '14px 16px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>
        <div role="note" style={{ background: '#FFF6D6', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.45 }}>
          <strong>Reminders only.</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {v.notAdvice.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        <section aria-labelledby="consulate-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="consulate-heading" style={h2}>
            Your consulate
          </h2>
          <p style={muted}>Sample list: seven consulates in two countries and two visa types, to show how this works. It is not the full list.</p>
          <ConsulatePicker consulates={v.consulates} visaTypes={v.visaTypes} current={v.watch ? { consulateId: v.watch.consulateId, visaType: v.watch.visaType } : null} />
        </section>

        <section aria-labelledby="alerts-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="alerts-heading" style={h2}>
            Wait-time alerts
          </h2>
          <p style={muted}>
            <strong>Example data.</strong> No real page is read tonight. The six monthly updates below are invented, to show what an alert looks like. For the real wait times, open travel.state.gov yourself (link not checked yet).
          </p>
          {v.watch ? (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>
              Following {v.watch.city} and the other consulates in {v.watch.country}, for {typeLabel}.
            </p>
          ) : (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>Pick a consulate above and I will tell you when its wait time changes.</p>
          )}
          {v.stopped ? (
            <div role="note" data-testid="alerts-stopped" style={{ background: '#FFF6D6', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.45 }}>
              <strong>Alerts are stopped.</strong> An update did not look the way I expected, so I left a note for the developer instead of guessing.
            </div>
          ) : null}
          {v.watch ? (
            v.alerts.length === 0 ? (
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>No changes so far.</p>
            ) : (
              <ul data-testid="alerts" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {v.alerts.map((al) => (
                  <li key={al.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <strong style={{ fontSize: 16, lineHeight: 1.35 }}>{al.message}</strong>
                    <span style={{ fontSize: 14, lineHeight: 1.45, color: '#4C6569' }}>{al.about}</span>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {v.watch ? <ExamplePlayer played={v.examples.played} total={v.examples.total} /> : null}
        </section>

        <section aria-labelledby="steps-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="steps-heading" style={h2}>
            Steps, in order
          </h2>
          <p style={muted}>
            {v.stepsDone} of {v.steps.length} ticked. I only link to pages I could check tonight. Where a link could not be checked, I name the official site and you open it yourself.
          </p>
          <StepList steps={v.steps} />
        </section>

        <section aria-labelledby="dates-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="dates-heading" style={h2}>
            Your dates
          </h2>
          <p style={muted}>
            Type a date where it happens. I show it in {v.zones.home} time. These are shown here only: nothing rings or is sent.
          </p>
          <DateList dates={v.dates} kinds={DATE_KINDS.map((k) => ({ id: k.id, label: k.label }))} zones={v.zones} />
        </section>

        <section aria-labelledby="pages-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="pages-heading" style={h2}>
            Pages you follow
          </h2>
          <p style={muted}>When an official page you follow changes, I say so and point you to it. I never say what the change means.</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {FOLLOWED_PAGES.map((p) => (
              <li key={p.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.45 }}>
                <a href={p.url} rel="noreferrer" style={{ fontWeight: 700, minHeight: 28, display: 'inline-flex', alignItems: 'center' }}>
                  {p.title}
                </a>
                {v.pageNotices.filter((n) => n.url === p.url).length === 0 ? (
                  <span style={{ color: '#4C6569' }}>No change noticed.</span>
                ) : (
                  v.pageNotices
                    .filter((n) => n.url === p.url)
                    .map((n) => (
                      <span key={n.id} data-testid="page-notice">
                        <strong>{n.text.replace(' Read it here.', '')}</strong>{' '}
                        <a href={n.url} rel="noreferrer" aria-label={`Read it here: ${n.title}`}>
                          Read it here.
                        </a>
                      </span>
                    ))
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Screen>
  );
}
