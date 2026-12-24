'use client';

// The interactive part of the bank finder: the area box, the three sort buttons,
// "More facts" on each card and the report form. Sizes follow design/source/BankFinder.html.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition, type CSSProperties, type FormEvent } from 'react';
import type { BankCardView, BanksView, FactView } from '@/server/banks/view';
import { ADDRESS_REFUSAL, looksLikeStreetAddress, sortBanks, SORTS, type SortKey } from '@/server/banks/rules';
import { chooseArea, sendReport } from './actions';

const INK = '#0F2A30';
const MUTED = '#4C6569';
const EDGE = '#6F8A8E';

const fieldStyle: CSSProperties = { minHeight: 46, boxSizing: 'border-box', width: '100%', borderRadius: 12, border: `1.5px solid ${EDGE}`, padding: '0 12px', font: `500 16px var(--font)`, color: INK, background: '#FFFFFF' };
const smallLabel: CSSProperties = { fontSize: 14, fontWeight: 600 };
const linkButton: CSSProperties = { border: 0, background: 'transparent', padding: 0, margin: 0, lineHeight: 'inherit', whiteSpace: 'nowrap', font: `600 14px var(--font)`, color: INK, textDecoration: 'underline', textUnderlineOffset: 3 };

export function BankFinder({ view }: { view: BanksView }) {
  const router = useRouter();
  const [sort, setSort] = useState<SortKey>('nearest');
  const [areaText, setAreaText] = useState(view.area.label);
  const [note, setNote] = useState<{ text: string; askElsewhere: boolean } | null>(null);
  const [busy, start] = useTransition();
  const banks = useMemo(() => sortBanks(view.banks, sort), [view.banks, sort]);

  function submitArea(e: FormEvent) {
    e.preventDefault();
    const typed = areaText.trim();
    if (!typed) return;
    if (looksLikeStreetAddress(typed)) {
      // Refused here in the browser, so the address is never sent anywhere.
      setAreaText(view.area.label);
      setNote({ text: ADDRESS_REFUSAL, askElsewhere: false });
      return;
    }
    start(async () => {
      const r = await chooseArea(typed);
      if (r.ok) {
        setNote(null);
        router.push(`/banks?area=${r.areaId}`);
      } else {
        if (looksLikeStreetAddress(typed)) setAreaText(view.area.label);
        setNote({ text: r.message, askElsewhere: r.askElsewhere });
      }
    });
  }

  return (
    <>
      <div style={{ padding: '14px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <form onSubmit={submitArea} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
          <label htmlFor="area" style={{ fontSize: 15, fontWeight: 600 }}>
            Where will you live?
          </label>
          <input
            id="area"
            name="area"
            type="text"
            autoComplete="off"
            value={areaText}
            onChange={(e) => setAreaText(e.target.value)}
            aria-describedby="area-note"
            style={{ minHeight: 50, boxSizing: 'border-box', width: '100%', borderRadius: 14, border: `1.5px solid ${EDGE}`, padding: '0 14px', font: `600 17px var(--font)`, color: INK, background: '#FFFFFF', marginTop: -6 }}
          />
          <button type="submit" className="sr-only" disabled={busy}>
            Show banks near this area
          </button>
          <div id="area-note" role="status" aria-live="polite" style={{ marginTop: note ? -4 : -12 }}>
            {note ? (
              <p className="field-error" style={{ fontSize: 15, lineHeight: 1.4 }}>
                {note.text}{' '}
                {note.askElsewhere ? (
                  <Link href="/handoff?playbook=bank" style={{ fontWeight: 600 }}>
                    Ask a bank a question
                  </Link>
                ) : null}
              </p>
            ) : null}
          </div>
        </form>
        <div role="group" aria-label="Sort the banks by" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          {SORTS.map((s) => {
            const on = s.key === sort;
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => setSort(s.key)}
                style={{ minHeight: 44, borderRadius: 12, border: `1.5px solid ${INK}`, background: on ? INK : '#FFFFFF', color: on ? '#FFFFFF' : INK, font: `600 15px var(--font)`, padding: '0 6px' }}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>
      <div data-testid="bank-list" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {banks.map((b) => (
          <BankCard key={b.id} bank={b} school={view.school} />
        ))}
      </div>
    </>
  );
}

function BankCard({ bank, school }: { bank: BankCardView; school: string }) {
  const [open, setOpen] = useState(false);
  const panel = `more-${bank.id}`;
  return (
    <article data-bank={bank.id} aria-labelledby={`bank-${bank.id}`} style={{ background: '#EEF5F5', borderRadius: 18, padding: '15px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <img src={bank.art} alt="" width={88} height={66} style={{ display: 'block', width: 88, height: 66, borderRadius: 12, objectFit: 'cover', flex: 'none' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <h2 id={`bank-${bank.id}`} style={{ margin: 0, fontSize: 19, lineHeight: 1.2, fontWeight: 700 }}>
            {bank.name}
          </h2>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{bank.distance.toFixed(1)} miles away</span>
        </div>
      </div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, fontSize: 15, lineHeight: 1.35 }}>
        {[bank.fee, bank.ssn].map((f) => (
          <div key={f.key}>
            <dt style={{ color: MUTED }}>{f.label}</dt>
            <dd style={{ margin: 0, fontWeight: 700 }}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <p style={{ fontSize: 14, lineHeight: 1.4, color: MUTED }}>
        {bank.sourceLine}{' '}
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)} style={linkButton}>
          {open ? 'Fewer facts' : 'More facts'}
          <span className="sr-only"> about {bank.name}</span>
        </button>
      </p>
      {open ? <MoreFacts id={panel} bank={bank} school={school} /> : null}
      {bank.ask ? (
        <Link
          href={bank.ask.href}
          aria-label={`Ask them tonight: ${bank.name}, ${bank.ask.about}`}
          style={{ minHeight: 46, borderRadius: 12, background: INK, color: '#FFFFFF', fontSize: 16, fontWeight: 700, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          Ask them tonight
        </Link>
      ) : null}
    </article>
  );
}

function Source({ fact }: { fact: FactView }) {
  return (
    <dd style={{ margin: 0, fontSize: 14, lineHeight: 1.4, color: MUTED }}>
      {fact.sourceText}
      {fact.quote ? <> They wrote: &ldquo;{fact.quote}&rdquo;</> : null}
      {fact.sourceUrl ? (
        fact.sampleLink ? (
          <>
            {' '}
            <span style={{ overflowWrap: 'anywhere' }}>{fact.sourceUrl}</span> (a sample link, not a real page)
          </>
        ) : (
          <>
            {' '}
            <Link href={fact.sourceUrl} style={{ color: INK, fontWeight: 600 }}>
              Read the conversation
            </Link>
          </>
        )
      ) : null}
    </dd>
  );
}

function MoreFacts({ id, bank, school }: { id: string; bank: BankCardView; school: string }) {
  const shown = new Set(['monthly_fee', 'ssn']);
  return (
    <div id={id} style={{ borderTop: '1px solid #C3D3D3', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {bank.sample ? <p style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600 }}>Sample data, invented for this demo. Not a real bank.</p> : null}
      <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {bank.facts.map((f) => (
          <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <dt style={{ fontSize: 14, lineHeight: 1.35, color: MUTED }}>{f.label}</dt>
            <dd style={{ margin: 0, fontSize: 15, lineHeight: 1.35, fontWeight: 700 }}>{f.value}</dd>
            <Source fact={f} />
            {f.askHref && !shown.has(f.key) ? (
              <dd style={{ margin: 0 }}>
                <Link href={f.askHref} aria-label={`Ask them tonight: ${bank.name}, ${f.label}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 32, fontSize: 14, fontWeight: 600, color: INK }}>
                  Ask them tonight
                </Link>
              </dd>
            ) : null}
          </div>
        ))}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <dt style={{ fontSize: 14, lineHeight: 1.35, color: MUTED }}>Branch</dt>
          <dd style={{ margin: 0, fontSize: 15, lineHeight: 1.35, fontWeight: 700 }}>
            {bank.branchName}, {bank.distance.toFixed(1)} miles away
          </dd>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <dt style={{ fontSize: 14, lineHeight: 1.35, color: MUTED }}>Complaints</dt>
          <dd style={{ margin: 0, fontSize: 15, lineHeight: 1.35, fontWeight: 700 }}>{bank.complaints}</dd>
          <dd style={{ margin: 0, fontSize: 14, lineHeight: 1.4, color: MUTED }}>
            {bank.complaints === 'No data' ? 'This bank is not in the public complaint data. That is not the same as no complaints.' : 'From public complaint data, compared by the size of the bank.'}
          </dd>
        </div>
      </dl>
      {bank.reviewsUrl ? (
        <p style={{ fontSize: 14, lineHeight: 1.4 }}>
          <a href={bank.reviewsUrl} rel="noreferrer" style={{ color: INK, fontWeight: 600 }}>
            Read reviews on the branch&rsquo;s own page
          </a>
        </p>
      ) : null}
      <Reports bank={bank} school={school} />
    </div>
  );
}

const ACCEPTED: Record<string, string> = { yes: 'Accepted', no: 'Not accepted', partly: 'Partly accepted' };

function Reports({ bank, school }: { bank: BankCardView; school: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  const [busy, start] = useTransition();
  const r = bank.reports;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    start(async () => {
      const result = await sendReport(bank.id, form);
      if (result.ok) {
        setError(null);
        setAdding(false);
        setThanks(true);
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  }

  const field = (name: string) => `${name}-${bank.id}`;
  return (
    <section aria-labelledby={`reports-${bank.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 id={`reports-${bank.id}`} style={{ margin: 0, fontSize: 16, lineHeight: 1.3, fontWeight: 700 }}>
        Student reports
      </h3>
      <p style={{ fontSize: 14, lineHeight: 1.4, color: MUTED }}>
        {r.line}
        {r.count > 0 ? ` Sent on ${r.days.join(', ')}.` : ' Reports come from Night Shift users, and nobody has sent one for this bank.'}
        {r.mode === 'individual' ? ' With fewer than five, each one is shown on its own and nothing is added up.' : ''}
        {r.accepted ? ` ${r.accepted.yes} of ${r.accepted.of} said their documents were accepted.` : ''}
      </p>
      {r.reports.length > 0 ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {r.reports.map((x) => (
            <li key={x.id} style={{ background: '#FFFFFF', borderRadius: 12, padding: '10px 12px', fontSize: 14, lineHeight: 1.45 }}>
              <strong>
                {x.day}, {x.school}
              </strong>
              <br />
              {x.branch} branch. Used: {x.documents}. {ACCEPTED[x.accepted]}. Took {x.howLong}.{x.surprise ? ` Surprise: ${x.surprise}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
      <div role="status" aria-live="polite">
        {thanks && !adding ? <p style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600 }}>Thanks. Your report is saved.</p> : null}
      </div>
      {adding ? (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }} noValidate>
          <p style={{ fontSize: 14, lineHeight: 1.4, color: MUTED }}>Six quick questions. Leave out account, card and ID numbers.</p>
          <label htmlFor={field('school')} style={smallLabel}>
            Your school
          </label>
          <input id={field('school')} name="school" type="text" defaultValue={school} maxLength={120} style={{ ...fieldStyle, marginTop: -6 }} />
          <label htmlFor={field('branch')} style={smallLabel}>
            Which branch
          </label>
          <input id={field('branch')} name="branch" type="text" defaultValue={bank.branchName} maxLength={120} style={{ ...fieldStyle, marginTop: -6 }} />
          <label htmlFor={field('documents')} style={smallLabel}>
            Documents you used
          </label>
          <input id={field('documents')} name="documents" type="text" maxLength={120} style={{ ...fieldStyle, marginTop: -6 }} />
          <label htmlFor={field('accepted')} style={smallLabel}>
            Were they accepted?
          </label>
          <select id={field('accepted')} name="accepted" defaultValue="yes" style={{ ...fieldStyle, marginTop: -6 }}>
            <option value="yes">Yes</option>
            <option value="partly">Partly</option>
            <option value="no">No</option>
          </select>
          <label htmlFor={field('howLong')} style={smallLabel}>
            How long it took
          </label>
          <input id={field('howLong')} name="howLong" type="text" maxLength={120} style={{ ...fieldStyle, marginTop: -6 }} />
          <label htmlFor={field('surprise')} style={smallLabel}>
            Anything surprising (you can leave this empty)
          </label>
          <textarea id={field('surprise')} name="surprise" rows={2} maxLength={400} style={{ ...fieldStyle, minHeight: 64, padding: '10px 12px', marginTop: -6, resize: 'vertical' }} />
          <div role="alert">{error ? <p className="field-error">{error}</p> : null}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 8 }}>
            <button type="submit" disabled={busy} style={{ minHeight: 46, borderRadius: 12, border: 0, background: INK, color: '#FFFFFF', font: `700 16px var(--font)` }}>
              Send report
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
              style={{ minHeight: 46, borderRadius: 12, border: `1.5px solid ${INK}`, background: 'transparent', color: INK, font: `600 16px var(--font)` }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setAdding(true);
            setThanks(false);
          }}
          style={{ alignSelf: 'flex-start', minHeight: 44, borderRadius: 12, border: `1.5px solid ${INK}`, background: 'transparent', color: INK, font: `600 15px var(--font)`, padding: '0 14px' }}
        >
          Add your report
        </button>
      )}
    </section>
  );
}
