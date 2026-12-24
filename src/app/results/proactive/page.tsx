import fs from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import { app } from '@/server/app';
import { costLine, costToday } from '@/server/proactive/cost';

export const metadata = { title: 'Test results: looking ahead' };

type Row = {
  id: string;
  title: string;
  note: string;
  mode: string;
  slot: string;
  expectedFirst: string;
  gotFirst: string;
  rightFirst: boolean;
  missedSomethingImportant: boolean;
  spokeWhenItShouldHaveStayedQuiet: boolean;
  tonight: { title: string; why: string; ready: string }[];
  canWait: string[];
  handled: string[];
  rankedBy: string;
};

type Results = {
  generatedAt: string;
  model: string;
  isStandIn: boolean;
  notice: string;
  total: number;
  nothingNeedsAttention: number;
  shouldStayQuiet: number;
  rightItemFirst: number;
  missedSomethingImportant: number;
  spokeWhenItShouldHaveStayedQuiet: number;
  secondItem: { checked: number; asExpected: number };
  neverSentAnything: boolean;
  neverApprovedAnything: boolean;
  perSituation: Row[];
};

function load(): Results | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), 'report', 'proactive-results.json'), 'utf8')) as Results;
  } catch {
    return null;
  }
}

const MODE: Record<string, string> = { wait: 'Wait for me', suggest: 'Suggest', small: 'Small things' };

function Situation({ r }: { r: Row }) {
  return (
    <details className={`result ${r.rightFirst ? 'ok' : 'bad'}`} open={!r.rightFirst}>
      <summary>
        <span className="result-mark">{r.rightFirst ? 'As expected' : 'NOT FIRST'}</span>
        <span className="result-id">{r.id}</span>
        <span>{r.title}</span>
      </summary>
      <div className="result-body">
        <p className="result-note">
          <strong>What should happen, and why:</strong> {r.note}
        </p>
        <p>
          Expected first: <strong>{r.expectedFirst}</strong>. It raised first: <strong>{r.gotFirst}</strong>.
        </p>
        {r.tonight.length > 0 ? (
          <ol className="result-turns">
            {r.tonight.map((t, i) => (
              <li key={i}>
                <div className="turn-us">
                  <span className="turn-who">Worth doing tonight, number {i + 1}</span>
                  {t.title}. {t.why} {t.ready}
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {r.canWait.length > 0 ? <p>Can wait: {r.canWait.join(' ')}</p> : null}
        {r.handled.length > 0 ? <p>Already handled: {r.handled.join(' ')}</p> : null}
        <p className="result-meta">
          Setting: {MODE[r.mode] ?? r.mode} · {r.slot === 'morning' ? 'morning report' : 'evening check-in'} · ranked by: {r.rankedBy}
        </p>
      </div>
    </details>
  );
}

// The proactive test from the brief: 40 simulated student situations, and what the model cost today.
export default async function ProactiveResults() {
  const r = load();
  const a = await app();
  const cost = await costToday(a.db, a.student, a.now);
  return (
    <div className="report on-light">
      <header className="report-head">
        <p>
          <Link href="/results">Back to the test results</Link>
        </p>
        <h1>Test results: looking ahead</h1>
      </header>
      <main>
        <h2>What the model cost today, per student</h2>
        <p data-testid="cost-line">
          <strong>{costLine(cost, a.standIn)}</strong>
        </p>
        <p className="report-small">
          Suggestions are found with plain code, which costs nothing. A model is only asked to put them in order and say why, and only at the two check-ins: the morning report and the evening check-in. That is two small calls per student per day at most, and none when there is nothing to
          rank.
          {cost.byPurpose.length > 0 ? ` Today by kind of call: ${cost.byPurpose.map((p) => `${p.purpose} ${p.calls}`).join(', ')}.` : ''}
        </p>

        {!r ? (
          <div className="report-notice">
            <strong>No results yet.</strong> Run <code>npm run test:unit</code> (or <code>npm run verify</code>) and reload this page.
          </div>
        ) : (
          <>
            <h2>The 40 situations</h2>
            <div className="report-notice" role="note">
              <strong>{r.isStandIn ? 'The AI itself has not been tested yet.' : `Ranked by ${r.model}.`}</strong> {r.notice}
            </div>
            <dl className="report-tiles">
              <div>
                <dt>Raised the right item first</dt>
                <dd>
                  {r.rightItemFirst} of {r.total}
                </dd>
              </div>
              <div>
                <dt>Missed something important</dt>
                <dd>{r.missedSomethingImportant}</dd>
              </div>
              <div>
                <dt>Spoke up when it should have stayed quiet</dt>
                <dd>{r.spokeWhenItShouldHaveStayedQuiet}</dd>
              </div>
              <div>
                <dt>Sent or approved anything on its own</dt>
                <dd>{r.neverSentAnything && r.neverApprovedAnything ? 'Never' : 'YES'}</dd>
              </div>
            </dl>
            <p className="report-small">
              Ranked by: {r.model}. Last run: {new Date(r.generatedAt).toUTCString()}. {r.nothingNeedsAttention} of the {r.total} are situations where nothing needs attention, and {r.shouldStayQuiet - r.nothingNeedsAttention} more should stay quiet because of the student&apos;s own
              settings or because the only thing on file can wait. Where a second item was expected, it was the expected one in {r.secondItem.asExpected} of {r.secondItem.checked}.
            </p>
            <p className="report-small">Followed official pages: the logic is tested with sample pages. No live page is read tonight, so no change notice can appear in the running app yet.</p>

            <h2>Where the first item was not the one expected</h2>
            {r.perSituation.filter((x) => !x.rightFirst).length === 0 ? <p>None in the last run. When there is one, it is listed here first, opened.</p> : null}
            {r.perSituation
              .filter((x) => !x.rightFirst)
              .map((x) => (
                <Situation key={x.id} r={x} />
              ))}

            <h2>Every situation</h2>
            {r.perSituation.map((x) => (
              <Situation key={`all-${x.id}`} r={x} />
            ))}
          </>
        )}
      </main>
    </div>
  );
}
