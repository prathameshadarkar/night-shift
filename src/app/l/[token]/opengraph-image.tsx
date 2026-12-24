// The picture a chat app shows next to the link. It is the same for every link
// and says nothing about the student or what the link is for.
import { ImageResponse } from 'next/og';

export const alt = 'A few quick questions. No app or account needed.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 96, background: '#BFE6F2', color: '#0F2A30' }}>
        <div style={{ fontSize: 40, fontWeight: 700 }}>Night Shift</div>
        <div style={{ fontSize: 92, fontWeight: 700, letterSpacing: -3, lineHeight: 1.05, marginTop: 24 }}>A few quick questions</div>
        <div style={{ fontSize: 44, marginTop: 28 }}>No app or account needed.</div>
      </div>
    ),
    size,
  );
}
