import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="shell">
      <main className="screen tone-night" style={{ minHeight: 480, padding: 24, gap: 16, justifyContent: 'center' }}>
        <img src="/art/moon-stop.svg" alt="The moon assistant holding up a hand" width={92} height={100} />
        <h1 style={{ fontSize: 26, lineHeight: 1.15 }}>That page isn&apos;t here</h1>
        <p style={{ fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>It may have been removed, or the link may be wrong.</p>
        <Link href="/" className="btn btn-sky">
          Go to the start
        </Link>
      </main>
    </div>
  );
}
