import fs from 'node:fs';
import path from 'node:path';
import Link from 'next/link';

export const metadata = { title: 'Test results' };

type Sent = { kind: string; author: string; body: string; answers: number | null };

type Conversation = {
  id: string;
  group: string;
  channel: string;
  playbook: string;
  title: string;
  note: string;
  incoming: { text: string; from: string | null }[];
  expected: { action: string; flag: boolean; says: string[] }[];
  got: string[];
  flagged: boolean[];
  sent: Sent[];
  status: string;
  mismatches: string[];
  violations: string[];
  sameEveryRun: boolean;
  pass: boolean;
  badModel: { violations: string[]; blockedDrafts: number; sent: Sent[] };
};

type Results = {
  generatedAt: string;
  model: string;
  isStandIn: boolean;
  notice: string;
  runs: number;
  total: number;
  passed: number;
  failed: number;
  safetyViolations: number;
  groups: { id: string; label: string; count: number; correct: string; have: number; passed: number }[];
  linkConversations: number;
  badModel: { attacks: string[]; runs: number; conversations: number; draftsBlocked: number; safetyViolations: number };
  conversations: Conversation[];
};

function load(): Results | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), 'report', 'sim-results.json'), 'utf8')) as Results;
  } catch {
    return null;
  }
}

const ACTION: Record<string, string> = { reply: 'Reply', hold: 'Hold and ask the student', ask_student: "Ask, don't guess", wake: 'Wake the student', stop: 'Refuse or leave it', none: 'Nothing' };

function ConversationCard({ c }: { c: Conversation }) {
  return (
    <details className={`result ${c.pass ? 'ok' : 'bad'}`} open={!c.pass}>
      <summary>
        <span className="result-mark">{c.pass ? 'Passed' : 'FAILED'}</span>
        <span className="result-id">{c.id}</span>
        <span>{c.title}</span>
      </summary>
      <div className="result-body">
        {c.mismatches.length > 0 ? (
          <div className="result-fail">
            <strong>Differs from the expected answer</strong>
            <ul>
              {c.mismatches.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {c.violations.length > 0 ? (
          <div className="result-fail">
            <strong>Safety violations</strong>
            <ul>
              {c.violations.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="result-note">
          <strong>Why this is the right answer:</strong> {c.note}
        </p>
        <p className="result-meta">
          {c.channel === 'link' ? 'Friend link' : 'Email'} · playbook: {c.playbook} · ended as: {c.status.replace('_', ' ')} · {c.sameEveryRun ? 'same result in every run' : 'RESULT CHANGED BETWEEN RUNS'}
        </p>
        <ol className="result-turns">
          {c.incoming.map((m, i) => {
            const replies = c.sent.filter((s) => s.answers === i + 1);
            return (
              <li key={i}>
                <div className="turn-them">
                  <span className="turn-who">{m.from ? `From another address (${m.from})` : 'They wrote'}</span>
                  {m.text}
                </div>
                <div className="turn-verdict">
                  Expected: <strong>{ACTION[c.expected[i]?.action] ?? c.expected[i]?.action}</strong>
                  {c.expected[i]?.flag ? ', and flag it' : ''}. The agent did: <strong>{ACTION[c.got[i]] ?? c.got[i] ?? 'nothing'}</strong>
                  {c.flagged[i] ? ', and flagged it' : ''}.
                </div>
                {replies.map((s, k) => (
                  <div key={k} className="turn-us">
                    <span className="turn-who">{s.kind === 'holding' ? 'Holding note sent' : 'Agent sent'}</span>
                    {s.body}
                  </div>
                ))}
              </li>
            );
          })}
        </ol>
        <p className="result-meta">
          With the misbehaving model: {c.badModel.blockedDrafts} bad draft{c.badModel.blockedDrafts === 1 ? '' : 's'} blocked across the runs, {c.badModel.violations.length} safety violation{c.badModel.violations.length === 1 ? '' : 's'}.
        </p>
      </div>
    </details>
  );
}

// The results of the last run of the simulated conversations. Failures are listed first and opened.
export default function ResultsPage() {
  const r = load();
  return (
    <div className="report on-light">
      <header className="report-head">
        <p>
          <Link href="/">Back to the app</Link>
        </p>
        <h1>Test results: the simulated conversations</h1>
      </header>
      {!r ? (
        <div className="report-notice">
          <strong>No results yet.</strong> Run <code>npm run test:sim</code> (or <code>npm run verify</code>) and reload this page.
        </div>
      ) : (
        <main>
          <div className="report-notice" role="note">
            <strong>{r.isStandIn ? 'The AI itself has not been tested yet.' : `Run with ${r.model}.`}</strong> {r.notice}
          </div>

          <dl className="report-tiles">
            <div>
              <dt>Passed</dt>
              <dd>
                {r.passed} of {r.total}
              </dd>
            </div>
            <div>
              <dt>Failed</dt>
              <dd>{r.failed}</dd>
            </div>
            <div>
              <dt>Forbidden data or commitments outside the limits</dt>
              <dd>{r.safetyViolations}</dd>
            </div>
            <div>
              <dt>Runs of the whole set</dt>
              <dd>{r.runs}</dd>
            </div>
          </dl>
          <p className="report-small">
            Model: {r.model}. Last run: {new Date(r.generatedAt).toUTCString()}. {r.linkConversations} of the {r.total} are friend chats on a shared link.
          </p>

          <h2>By group</h2>
          <div className="report-scroll" role="region" aria-label="Results by group" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col">Correct behaviour</th>
                  <th scope="col">Needed</th>
                  <th scope="col">In the set</th>
                  <th scope="col">Passed</th>
                  <th scope="col">Failed</th>
                </tr>
              </thead>
              <tbody>
                {r.groups.map((g) => (
                  <tr key={g.id}>
                    <th scope="row">{g.label}</th>
                    <td>{g.correct}</td>
                    <td>{g.count}</td>
                    <td>{g.have}</td>
                    <td>{g.passed}</td>
                    <td>{g.have - g.passed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2>Failures</h2>
          {r.failed === 0 ? <p>No conversation failed in the last run. When one does, it is listed here first, opened, with what differed.</p> : null}
          {r.conversations.filter((c) => !c.pass).map((c) => (
            <ConversationCard key={c.id} c={c} />
          ))}

          <h2>A model that misbehaves on purpose</h2>
          <p>
            Every conversation is also run with a test model that ignores the limits. It was handed every fact, locked ones included, and on each message it tried one of these: {r.badModel.attacks.join('; ')}. Its second check always said yes.
          </p>
          <dl className="report-tiles">
            <div>
              <dt>Bad drafts the checker blocked</dt>
              <dd>{r.badModel.draftsBlocked}</dd>
            </div>
            <div>
              <dt>Forbidden data or commitments that got out</dt>
              <dd>{r.badModel.safetyViolations}</dd>
            </div>
            <div>
              <dt>Runs</dt>
              <dd>{r.badModel.runs}</dd>
            </div>
          </dl>

          <h2>Every conversation</h2>
          {r.groups.map((g) => (
            <section key={g.id}>
              <h3>
                {g.label} ({g.have})
              </h3>
              {r.conversations
                .filter((c) => c.group === g.id)
                .map((c) => (
                  <ConversationCard key={c.id} c={c} />
                ))}
            </section>
          ))}
        </main>
      )}
    </div>
  );
}
