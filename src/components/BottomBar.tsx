// The bottom bar: the four places of the app, on every screen. Everything else is one tap
// further, under "More". No page needs the Simulation panel to be reached.
import Link from 'next/link';

const TONIGHT = ['tonight', 'handoff', 'working', 'plan', 'brief', 'call', 'conversation', 'shortlist'];

const EXACT = { today: 'check-in', tonight: 'tonight', morning: 'morning', more: 'more' } as const;

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const ICONS = {
  today: <path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z" {...stroke} />,
  tonight: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" {...stroke} />,
  morning: (
    <g {...stroke}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </g>
  ),
  more: (
    <g fill="currentColor">
      <circle cx="5.5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="18.5" cy="12" r="1.8" />
    </g>
  ),
};

/** Steps of a handoff: one way forward, and a Back arrow. The bar would only sit on top of the button that matters. */
const STEPS = ['handoff', 'plan', 'brief', 'call'];

export function BottomBar({ name }: { name: string }) {
  if (STEPS.includes(name)) return null;
  const here = name === 'check-in' ? 'today' : TONIGHT.includes(name) ? 'tonight' : name === 'morning' ? 'morning' : 'more';
  const places = [
    { id: 'today', href: '/check-in', label: 'Today' },
    { id: 'tonight', href: '/tonight', label: 'Tonight' },
    { id: 'morning', href: '/morning', label: 'Morning' },
    { id: 'more', href: '/more', label: 'More' },
  ] as const;
  return (
    <nav className="bottombar" aria-label="Main">
      {places.map((p) => (
        // "page" only on the place itself; "true" on a screen that belongs to it (Deadlines belongs to More).
        <Link key={p.id} href={p.href} aria-current={here !== p.id ? undefined : EXACT[p.id] === name ? 'page' : 'true'}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
            {ICONS[p.id]}
          </svg>
          <span>{p.label}</span>
        </Link>
      ))}
    </nav>
  );
}
