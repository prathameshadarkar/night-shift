import { BackHeader, Screen } from '@/components/Screen';
import { zonedParts } from '@/core/time';
import { app } from '@/server/app';
import { askableOffices, deadlineCards, deadlineReader } from '@/server/deadlines';
import { DeadlineFinder } from './DeadlineFinder';
import { SavedDeadline } from './SavedDeadline';

export const metadata = { title: 'Deadlines' };

const COMMON_ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'Europe/London', 'Europe/Dublin', 'Europe/Berlin', 'Europe/Paris', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Dhaka', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Australia/Adelaide', 'Pacific/Auckland', 'UTC'];

// Deadlines (not designed yet: built from the same parts as the morning report).
// Paste an email, check each date against its sentence, confirm it, and see it in both time zones.
export default async function DeadlinesPage() {
  const a = await app();
  const cards = await deadlineCards(a.db, a.student, a.now);
  const reader = deadlineReader(a.ctx.model);
  const zones = [...new Set([a.student.their_tz, a.student.home_tz, ...COMMON_ZONES])];
  const student = { home_tz: a.student.home_tz, home_city: a.student.home_city, their_tz: a.student.their_tz, their_city: a.student.their_city };
  return (
    <Screen tone="day" minHeight={900} name="deadlines">
      <BackHeader href="/tonight" title="Deadlines" />
      <p style={{ margin: '6px 20px 0', fontSize: 16, lineHeight: 1.45, color: '#4C6569' }}>
        Paste an email and I will find the dates in it. You check each one against the sentence it came from. Nothing is saved until you say so.
      </p>

      <DeadlineFinder student={student} zones={zones} offices={askableOffices()} thisYear={zonedParts(a.now, a.student.home_tz).year} nowIso={a.now.toISOString()} standIn={reader.isStandIn} readerName={reader.name} />

      <section aria-labelledby="saved-heading" style={{ padding: '8px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 id="saved-heading" style={{ margin: '0 4px', fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>
          Your deadlines
        </h2>
        {cards.length === 0 ? <p style={{ margin: '0 4px', fontSize: 15, lineHeight: 1.45, color: '#4C6569' }}>None saved yet.</p> : null}
        {cards.map((c) => (
          <SavedDeadline key={c.id} card={c} zoneName={c.local.zone === a.student.their_tz ? a.student.their_city : c.local.zone === a.student.home_tz ? a.student.home_city : c.local.zone.replace(/_/g, ' ')} />
        ))}
      </section>

      <p style={{ margin: 'auto 20px 18px', paddingTop: 20, fontSize: 14, lineHeight: 1.45, color: '#4C6569' }}>
        This is a helper. The email itself is the official source, so check the date there. Forwarding an email to me and reading a screenshot are not built yet: paste the text instead.
      </p>
    </Screen>
  );
}
