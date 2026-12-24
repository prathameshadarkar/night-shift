import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { callView } from '@/server/calls';
import { CallAnswerBox } from './CallAnswerBox';

export const metadata: Metadata = { title: 'Call them yourself' };

const h2 = { margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const soft = { fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' } as const;

// Not a designed screen: built from the same parts. For the part of a job that can't be done by email.
// The agent does not pretend it can: it gives the best time to call, a script, and a place for the answer.
export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await callView(await app(), id);
  if (!v) notFound();
  return (
    <Screen tone="night" minHeight={900} name="call">
      <BackHeader href={`/jobs/${v.job.id}`} title="Call them yourself" />
      <div style={{ padding: '12px 16px 0', display: 'flex', gap: 12, alignItems: 'center' }}>
        <img src="/art/moon-stop.svg" alt="The moon assistant holding up a hand" width={92} height={100} style={{ display: 'block', width: 92, height: 100, flex: 'none' }} />
        <div className="on-light" style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: '18px 18px 18px 4px', padding: '13px 15px', fontSize: 16, lineHeight: 1.4 }}>
          <strong>{v.why}</strong> I can&apos;t do this part by email, so here is everything you need for the call.
        </div>
      </div>

      <div style={{ padding: '20px 16px 0', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section aria-labelledby="call-when" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="call-when" style={h2}>
            Best time to call
          </h2>
          {v.best ? (
            <div data-testid="best-time" style={{ background: '#193A41', borderRadius: 16, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 18, lineHeight: 1.3, fontWeight: 700 }}>{v.best.when}</div>
              <div style={soft}>
                {v.best.their} {v.best.until}
              </div>
            </div>
          ) : null}
          <p style={soft}>{v.hoursLine}</p>
        </section>

        <section aria-labelledby="call-script" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="call-script" style={h2}>
            What to say
          </h2>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {v.script.map((line, i) => (
              <li key={line} style={{ display: 'grid', gridTemplateColumns: '26px minmax(0, 1fr)', gap: 10, background: '#193A41', borderRadius: 12, padding: '10px 12px', fontSize: 15, lineHeight: 1.4 }}>
                <strong style={{ color: '#BFE6F2' }}>{i + 1}</strong>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </section>

        {v.haveReady.length > 0 ? (
          <section aria-labelledby="call-ready" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 id="call-ready" style={h2}>
              Have ready
            </h2>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 15, lineHeight: 1.42 }}>
              {v.haveReady.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="call-answer-heading" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 id="call-answer-heading" style={h2}>
            After the call
          </h2>
          {v.done ? <p style={soft}>Saved. I ticked this step in the plan.</p> : null}
          {v.answers.map((ans, i) => (
            <div key={`${ans.at}-${i}`} data-testid="saved-answer" style={{ background: '#24505A', borderRadius: '16px 4px 16px 16px', padding: '11px 14px', fontSize: 15, lineHeight: 1.42, overflowWrap: 'anywhere' }}>
              <div style={{ fontSize: 13, color: '#C6D8D8' }}>You, {ans.at}</div>
              {ans.text}
            </div>
          ))}
          <CallAnswerBox jobId={v.job.id} who={v.who} done={v.done} />
        </section>
      </div>

      <div style={{ marginTop: 'auto', padding: '20px 16px 16px' }}>
        <Link href={`/jobs/${v.job.id}/plan`} className="btn btn-ghost-night">
          See the plan
        </Link>
      </div>
    </Screen>
  );
}
