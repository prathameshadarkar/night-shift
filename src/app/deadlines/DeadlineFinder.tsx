'use client';

// Paste an email, see each date next to the sentence it came from, answer what the
// email leaves out, and only then save. The questions come from plain code
// (src/core/deadlines.ts): it never fills a gap itself.
import { useRouter } from 'next/navigation';
import { useState, useTransition, type CSSProperties } from 'react';
import type { Found } from '@/adapters/deadlines';
import { asWritten, describeDay, inBothZones, QUESTION, resolveDeadline, workBackwards, yearsThatFit, zoneLabel, type Answers, type Need } from '@/core/deadlines';
import { MONTH_NAMES } from '@/core/time';
import { findDeadlinesAction, saveDeadlineAction } from './actions';

type Student = { home_tz: string; home_city: string; their_tz: string; their_city: string };
type Office = { id: string; name: string; who: string };

const choice = (on: boolean): CSSProperties => ({ minHeight: 44, padding: '6px 14px', borderRadius: 12, border: '1.5px solid #0F2A30', background: on ? '#0F2A30' : '#FFFFFF', color: on ? '#FFFFFF' : '#0F2A30', font: '600 15px var(--font)', textAlign: 'left' });
const field: CSSProperties = { minHeight: 44, borderRadius: 12, border: '1.5px solid #6F8A8E', padding: '0 12px', font: '500 16px var(--font)', color: '#0F2A30', background: '#FFFFFF', maxWidth: '100%' };
const legend: CSSProperties = { fontSize: 15, fontWeight: 700, lineHeight: 1.35, padding: 0, marginBottom: 8 };
const group: CSSProperties = { border: 0, margin: 0, padding: 0, minWidth: 0 };

/** The order questions are shown in. A question stays on the card after it is answered, so the answer can be changed. */
const ASK_ORDER: Need[] = ['order', 'sent_date', 'which_day', 'year', 'weekday_mismatch', 'time', 'midnight', 'zone', 'zone_season', 'happens_twice', 'no_such_time', 'no_such_day'];

function FoundCard({ found, email, student, zones, offices, office, thisYear, nowIso, onGone }: { found: Found; email: string; student: Student; zones: string[]; offices: Office[]; office: string | null; thisYear: number; nowIso: string; onGone: () => void }) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [asked, setAsked] = useState<Need[]>([]);
  const [title, setTitle] = useState(found.title);
  // Whether she is waiting on someone is hers to say. The email is only a hint about who that would be.
  const [playbookId, setPlaybookId] = useState<string>('');
  const hinted = offices.find((o) => o.id === office) ?? null;
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, start] = useTransition();
  const id = `f-${found.sentence.length}-${found.dateWords.replace(/\W+/g, '')}`;

  const r = resolveDeadline(found, answers);
  const now = new Date(nowIso);
  const passed = !!r.dueAt && r.dueAt <= now;
  const set = (patch: Answers) => {
    // Whatever was being asked just now stays on the card.
    setAsked([...new Set([...asked, ...r.needs])]);
    setAnswers({ ...answers, ...patch });
    setError('');
  };
  // "This time does not exist" and "this day does not exist" are only shown while they are true.
  const open = ASK_ORDER.filter((n) => r.needs.includes(n) || (asked.includes(n) && n !== 'no_such_time' && n !== 'no_such_day' && (n !== 'which_day' || r.days.length > 1) && (n !== 'weekday_mismatch' || !!r.mismatch)));
  const who = offices.find((o) => o.id === playbookId)?.who ?? null;
  const advice = r.dueAt && who && !passed ? workBackwards(now, r.dueAt, { tz: student.their_tz, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' }, who) : null;

  const save = () =>
    start(async () => {
      const res = await saveDeadlineAction({ email, found, answers, title, playbookId: playbookId || null });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(true);
      router.refresh();
    });

  if (saved) {
    return (
      <div role="status" style={{ background: '#EEF5F5', borderRadius: 18, padding: '14px 16px', fontSize: 15, lineHeight: 1.45 }}>
        <strong>Saved: {title}.</strong> It is in your list below, with a reminder the day before.
      </div>
    );
  }

  const question = (need: Need) => {
    const d = found.date;
    switch (need) {
      case 'order':
        if (d.kind !== 'numeric') return null;
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{QUESTION.order}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" aria-pressed={answers.order === 'day_first'} style={choice(answers.order === 'day_first')} onClick={() => set({ order: 'day_first' })}>
                {d.first} {MONTH_NAMES[d.second - 1]}
              </button>
              <button type="button" aria-pressed={answers.order === 'month_first'} style={choice(answers.order === 'month_first')} onClick={() => set({ order: 'month_first' })}>
                {d.second} {MONTH_NAMES[d.first - 1]}
              </button>
            </div>
          </fieldset>
        );
      case 'sent_date':
        return (
          <div key={need}>
            <label htmlFor={`${id}-sent`} style={{ ...legend, display: 'block' }}>
              The email says &ldquo;{found.dateWords}&rdquo; and no calendar date. What day was it sent?
            </label>
            <input
              id={`${id}-sent`}
              type="date"
              style={field}
              onChange={(e) => {
                const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.target.value);
                set({ sentOn: m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : undefined, pick: undefined });
              }}
            />
          </div>
        );
      case 'which_day':
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>
              &ldquo;{found.dateWords}&rdquo; could be more than one day. {QUESTION.which_day}
            </legend>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {r.days.map((day, i) => (
                <button key={i} type="button" aria-pressed={answers.pick === i} style={choice(answers.pick === i)} onClick={() => set({ pick: i })}>
                  {describeDay(day)}
                </button>
              ))}
            </div>
          </fieldset>
        );
      case 'year': {
        const fits = yearsThatFit(found, thisYear);
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{QUESTION.year}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {fits.map((y) => (
                <button key={y} type="button" aria-pressed={answers.year === y} style={choice(answers.year === y)} onClick={() => set({ year: y, dateIsRight: undefined })}>
                  {y}
                </button>
              ))}
              <label htmlFor={`${id}-year`} className="sr-only">
                Another year
              </label>
              <input
                id={`${id}-year`}
                type="number"
                inputMode="numeric"
                min={2000}
                max={2100}
                placeholder="Another year"
                style={{ ...field, width: 150 }}
                onChange={(e) => set({ year: e.target.value ? Number(e.target.value) : undefined, dateIsRight: undefined })}
              />
            </div>
            {d.kind === 'calendar' && d.weekday !== null && fits.length > 0 ? <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569', marginTop: 6 }}>Shown: the years in which that date falls on the weekday the email names. Check it against the email.</p> : null}
          </fieldset>
        );
      }
      case 'weekday_mismatch':
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{r.mismatch} Which is right?</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" aria-pressed={!!answers.dateIsRight} style={choice(!!answers.dateIsRight)} onClick={() => set({ dateIsRight: true })}>
                The date is right
              </button>
            </div>
            <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569', marginTop: 6 }}>If the weekday is right instead, ask them which date they mean before you save this.</p>
          </fieldset>
        );
      case 'time':
        return (
          <div key={need}>
            <label htmlFor={`${id}-time`} style={{ ...legend, display: 'block' }}>
              {found.time?.kind === 'words' ? `The email says “${found.time.words}”, which is not a clock time. What time is it due?` : QUESTION.time}
            </label>
            <input
              id={`${id}-time`}
              type="time"
              style={field}
              onChange={(e) => {
                const m = /^(\d{2}):(\d{2})$/.exec(e.target.value);
                set({ hour: m ? Number(m[1]) : undefined, minute: m ? Number(m[2]) : undefined });
              }}
            />
          </div>
        );
      case 'midnight':
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{QUESTION.midnight}</legend>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button type="button" aria-pressed={answers.midnight === 'start'} style={choice(answers.midnight === 'start')} onClick={() => set({ midnight: 'start' })}>
                The start of that day (the night before)
              </button>
              <button type="button" aria-pressed={answers.midnight === 'end'} style={choice(answers.midnight === 'end')} onClick={() => set({ midnight: 'end' })}>
                The end of that day
              </button>
            </div>
          </fieldset>
        );
      case 'zone': {
        const offered = found.zone && found.zone.candidates.length > 0 ? found.zone.candidates : [student.their_tz, student.home_tz];
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{found.zone && found.zone.candidates.length > 0 ? `“${found.zone.said}” is used for more than one time zone. Which one?` : QUESTION.zone}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {offered.map((z) => (
                <button key={z} type="button" aria-pressed={answers.zone === z} style={choice(answers.zone === z)} onClick={() => set({ zone: z })}>
                  {zoneLabel(z, student)} time
                </button>
              ))}
              <label htmlFor={`${id}-zone`} className="sr-only">
                Another time zone
              </label>
              <select id={`${id}-zone`} style={field} value={answers.zone && !offered.includes(answers.zone) ? answers.zone : ''} onChange={(e) => set({ zone: e.target.value || undefined })}>
                <option value="">Another time zone</option>
                {zones
                  .filter((z) => !offered.includes(z))
                  .map((z) => (
                    <option key={z} value={z}>
                      {z.replace(/_/g, ' ')}
                    </option>
                  ))}
              </select>
            </div>
          </fieldset>
        );
      }
      case 'zone_season':
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>
              The email says &ldquo;{found.zone?.said}&rdquo;, but the clocks in {r.zone ? zoneLabel(r.zone, student) : 'that place'} are an hour off that on this date. Which did they mean?
            </legend>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button type="button" aria-pressed={answers.season === 'local_clock'} style={choice(answers.season === 'local_clock')} onClick={() => set({ season: 'local_clock' })}>
                The time on the clocks there that day
              </button>
              <button type="button" aria-pressed={answers.season === 'as_written'} style={choice(answers.season === 'as_written')} onClick={() => set({ season: 'as_written' })}>
                Exactly {found.zone?.said}, as written
              </button>
            </div>
          </fieldset>
        );
      case 'happens_twice':
        return (
          <fieldset key={need} style={group}>
            <legend style={legend}>{QUESTION.happens_twice}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" aria-pressed={answers.twice === 'first'} style={choice(answers.twice === 'first')} onClick={() => set({ twice: 'first' })}>
                The first time
              </button>
              <button type="button" aria-pressed={answers.twice === 'second'} style={choice(answers.twice === 'second')} onClick={() => set({ twice: 'second' })}>
                The second time, an hour later
              </button>
            </div>
          </fieldset>
        );
      default:
        return (
          <p key={need} style={{ fontSize: 15, lineHeight: 1.4, fontWeight: 600 }}>
            {QUESTION[need]}
          </p>
        );
    }
  };

  return (
    <article aria-label={`Found: ${found.title}`} data-found style={{ background: '#EEF5F5', borderRadius: 18, padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>{found.quoted ? 'From an older message inside this email. It may have been replaced.' : 'From the email'}</div>
        <blockquote data-sentence style={{ margin: 0, padding: '10px 12px', background: '#FFFFFF', borderRadius: 12, fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
          {found.sentence}
        </blockquote>
        <div style={{ fontSize: 15, lineHeight: 1.4 }}>
          <span style={{ color: '#4C6569' }}>The date as written: </span>
          <strong>{asWritten(found)}</strong>
        </div>
      </div>

      {open.map(question)}

      {r.dueAt && r.zone ? (
        <div data-both role="status" style={{ background: '#FFF6D6', borderRadius: 12, padding: '10px 12px', fontSize: 16, lineHeight: 1.4 }}>
          <strong>{inBothZones(r.dueAt, r.zone, student)}</strong>
          {passed ? <div style={{ fontSize: 15, marginTop: 4 }}>This date has already passed, so there is nothing to save.</div> : null}
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor={`${id}-title`} style={{ fontSize: 15, fontWeight: 700 }}>
          Short name
        </label>
        <input id={`${id}-title`} type="text" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} style={{ ...field, width: '100%' }} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor={`${id}-office`} style={{ fontSize: 15, fontWeight: 700 }}>
          Does it need an answer from someone first?
        </label>
        <select id={`${id}-office`} value={playbookId} onChange={(e) => setPlaybookId(e.target.value)} style={{ ...field, width: '100%' }}>
          <option value="">No, I can do this myself</option>
          {offices.map((o) => (
            <option key={o.id} value={o.id}>
              Yes: the {o.who} ({o.name})
            </option>
          ))}
        </select>
        {advice ? (
          <p data-advice style={{ fontSize: 15, lineHeight: 1.42 }}>
            {advice.line}
          </p>
        ) : null}
        {!playbookId && hinted ? (
          <p data-office-hint style={{ fontSize: 15, lineHeight: 1.42, color: '#4C6569' }}>
            This email reads like it is from the {hinted.who}. Pick them above only if you are waiting on their answer before you can do this.
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" style={{ fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
        <button type="button" className="btn btn-ink" style={{ minHeight: 48, fontSize: 16 }} disabled={busy || r.needs.length > 0 || !r.dueAt || passed || !title.trim()} onClick={save}>
          {busy ? 'Saving…' : 'Save this deadline'}
        </button>
        <button type="button" className="btn btn-ghost-day" style={{ minHeight: 48 }} disabled={busy} onClick={onGone}>
          Not a deadline
        </button>
      </div>
      {r.needs.length > 0 ? <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569' }}>Answer the question{r.needs.length === 1 ? '' : 's'} above first. I do not fill in what the email leaves out.</p> : null}
    </article>
  );
}

export function DeadlineFinder({ student, zones, offices, thisYear, nowIso, standIn, readerName }: { student: Student; zones: string[]; offices: Office[]; thisYear: number; nowIso: string; standIn: boolean; readerName: string }) {
  const [email, setEmail] = useState('');
  const [read, setRead] = useState<{ email: string; found: Found[]; office: string | null; round: number } | null>(null);
  const [gone, setGone] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const find = () =>
    start(async () => {
      const res = await findDeadlinesAction(email);
      if (!res.ok) {
        setError(res.error);
        setRead(null);
        return;
      }
      setError('');
      setGone([]);
      setRead({ email, found: res.found, office: res.office, round: (read?.round ?? 0) + 1 });
    });

  const shown = read ? read.found.map((f, i) => ({ f, i })).filter((x) => !gone.includes(x.i)) : [];

  return (
    <section aria-labelledby="find-heading" style={{ padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 id="find-heading" className="sr-only">
        Find the deadlines in an email
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="email-text" style={{ fontSize: 15, fontWeight: 600 }}>
          Paste the email
        </label>
        <textarea
          id="email-text"
          rows={7}
          value={email}
          maxLength={20000}
          onChange={(e) => {
            setEmail(e.target.value);
            setError('');
          }}
          placeholder="Paste the whole email here, with its date line if it has one."
          style={{ borderRadius: 14, border: '1.5px solid #6F8A8E', padding: 12, resize: 'vertical', background: '#FFFFFF', color: '#0F2A30', font: '400 15px/1.45 var(--font)', width: '100%' }}
        />
      </div>
      <p style={{ fontSize: 14, lineHeight: 1.45, color: '#4C6569' }}>
        {standIn ? 'Tonight the dates are found by simple rules, not by the AI, so some will be missed. Read the email yourself as well.' : `The dates are found by ${readerName}. Check each one against its sentence.`}
      </p>
      {error ? (
        <p role="alert" style={{ fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <button type="button" className="btn btn-ink" disabled={busy || !email.trim()} onClick={find}>
        {busy ? 'Reading…' : 'Find the deadlines'}
      </button>

      {read ? (
        <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p data-found-count style={{ fontSize: 16, lineHeight: 1.4, fontWeight: 600 }}>
            {read.found.length === 0 ? 'I found no deadline in this email. If you can see one, the rules I follow missed it.' : read.found.length === 1 ? 'I found one date that looks like a deadline. Check it against the sentence.' : `I found ${read.found.length} dates that look like deadlines. Check each against its sentence.`}
          </p>
          {shown.map(({ f, i }) => (
            <FoundCard key={`${read.round}-${i}`} found={f} email={read.email} student={student} zones={zones} offices={offices} office={read.office} thisYear={thisYear} nowIso={nowIso} onGone={() => setGone([...gone, i])} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
