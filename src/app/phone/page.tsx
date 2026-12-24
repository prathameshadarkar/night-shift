import type { Metadata } from 'next';
import Link from 'next/link';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { MAX_MONTHS } from '@/server/phone/compare';
import { phoneView } from '@/server/phone/view';

export const metadata: Metadata = { title: 'Phone: three routes' };

const muted = { fontSize: 14, lineHeight: 1.4, color: '#4C6569' } as const;

// Not a designed screen: built from the same parts as the bank finder.
// Sample plans, labelled as samples. It compares and never names a "best" plan.
export default async function PhonePage({ searchParams }: { searchParams: Promise<{ months?: string | string[] }> }) {
  const sp = await searchParams;
  const a = await app();
  const v = await phoneView(a.db, a.student, { months: typeof sp.months === 'string' ? sp.months : undefined });
  return (
    <Screen tone="day" minHeight={900} name="phone">
      <BackHeader href="/check-in" title="Three ways to stay connected" />
      <p style={{ margin: '8px 20px 0', fontSize: 16, lineHeight: 1.45, color: '#4C6569' }}>Sample plans with invented names and prices. They show how the comparison works. None is a real offer.</p>

      <div style={{ padding: '14px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div data-testid="us-number-need" style={{ background: v.need.usNumber ? '#FFF6D6' : '#EEF5F5', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.42 }}>
          {v.need.usNumber ? (
            <>
              <strong>You need a US number.</strong> {v.need.why} {v.headline}
            </>
          ) : (
            <>
              <strong>Nothing you have handed me needs a US number yet.</strong> If a bank or an office says you need one, I will point it out here before you pay for anything.
            </>
          )}
        </div>

        <form method="get" action="/phone" style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="months" style={{ fontSize: 15, fontWeight: 600 }}>
              How many months will you use it?
            </label>
            <input
              id="months"
              name="months"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_MONTHS}
              defaultValue={v.months}
              style={{ minHeight: 48, width: '100%', borderRadius: 14, border: '1.5px solid #6F8A8E', padding: '0 14px', font: '600 17px var(--font)', color: '#0F2A30', background: '#FFFFFF' }}
            />
          </div>
          <button type="submit" className="btn btn-ghost-day" style={{ minHeight: 48, flex: 'none' }}>
            Update
          </button>
        </form>
        <p style={muted}>
          {v.phone ? `Your phone: ${v.phone}.` : 'I do not know which phone you have. Before you pick, check that it is unlocked and whether it can use an eSIM.'} Costs below are for {v.months} month{v.months === 1 ? '' : 's'}.
        </p>
      </div>

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {v.cards.map((c) => (
          <section key={c.id} data-plan={c.id} aria-labelledby={`plan-${c.id}`} style={{ background: '#EEF5F5', borderRadius: 18, padding: '15px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <img src="/art/tile-phone.svg" alt="" width={88} height={66} style={{ display: 'block', width: 88, height: 66, borderRadius: 12, objectFit: 'cover', flex: 'none' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <h2 id={`plan-${c.id}`} style={{ margin: 0, fontSize: 19, lineHeight: 1.2, fontWeight: 700 }}>
                  {c.routeName}
                </h2>
                <span style={{ fontSize: 15, fontWeight: 600 }}>{c.name} (sample)</span>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, fontSize: 15, lineHeight: 1.35 }}>
              <div>
                <div style={{ color: '#4C6569' }}>Over {v.months} month{v.months === 1 ? '' : 's'}</div>
                <div style={{ fontWeight: 700 }}>{c.total}</div>
              </div>
              <div>
                <div style={{ color: '#4C6569' }}>Price</div>
                <div style={{ fontWeight: 700 }}>{c.priceLine}</div>
              </div>
            </div>
            {c.costly ? (
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>
                <strong>Watch the price.</strong> {c.costly}
              </p>
            ) : null}
            {c.warnings.map((w) => (
              <p key={w} style={{ margin: 0, fontSize: 15, lineHeight: 1.4, fontWeight: 700, color: '#8A2A12' }}>
                {w}
              </p>
            ))}
            <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {c.facts.map((f) => (
                <div key={f.label} style={{ fontSize: 15, lineHeight: 1.35 }}>
                  <dt style={{ color: '#4C6569' }}>{f.label}</dt>
                  <dd style={{ margin: 0 }}>
                    <strong>{f.value}</strong>
                    <span style={{ display: 'block', ...muted }}>{f.source}</span>
                    {f.quote ? <span style={{ display: 'block', ...muted }}>Their words: &ldquo;{f.quote}&rdquo;</span> : null}
                  </dd>
                </div>
              ))}
              <div style={{ fontSize: 15, lineHeight: 1.35 }}>
                <dt style={{ color: '#4C6569' }}>Your phone must be</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{c.phoneMust}</dd>
              </div>
            </dl>
            {c.askHref ? (
              <Link href={c.askHref} className="btn btn-ink" style={{ minHeight: 46, fontSize: 16 }}>
                Ask this carrier tonight
              </Link>
            ) : null}
            {c.conversationHref ? (
              <Link href={c.conversationHref} style={{ fontSize: 15, fontWeight: 600, minHeight: 32, display: 'inline-flex', alignItems: 'center' }}>
                Read the conversation
              </Link>
            ) : null}
          </section>
        ))}
      </div>

      <p style={{ margin: 'auto 20px 18px', ...muted }}>
        Keep your home number active: your home bank may send login codes to it. Sample plans. I compare facts and never pick a &ldquo;best&rdquo; plan, and I never buy one or share card details.
      </p>
    </Screen>
  );
}
