// The phone app is the same screens packed into an Android app, with no server behind it.
// A few lines that are true on the web would be untrue there. This file holds the switch
// and the wording for those few places. It is set when the phone app is built
// (phone/vite.config.ts) and is never set on the web.
import Link from 'next/link';

export const IS_PHONE_APP = process.env.NIGHT_SHIFT_PHONE === '1';

/** Shown in place of the Share buttons: a link that lives inside this phone can't reach anyone else. */
export function PhoneLinkNote({ token }: { token: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="notice" role="note" style={{ margin: 0, background: '#FFF6D6', color: '#0F2A30' }}>
        <strong>This link only works on this phone.</strong> This app runs entirely on your phone, so a friend can&apos;t open the link from theirs, and there is no point sharing it. You can see what a friend would see.
      </p>
      <Link href={`/l/${token}`} className="btn btn-sky">
        See what a friend would see
      </Link>
    </div>
  );
}
