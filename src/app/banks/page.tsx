import type { Metadata } from 'next';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { banksView } from '@/server/banks/view';
import { BankFinder } from './BankFinder';

export const metadata: Metadata = { title: 'Banks near you' };

// Designed screen 11. Sample banks tonight, labelled as samples. It compares facts
// and never names a "best" bank.
export default async function BanksPage({ searchParams }: { searchParams: Promise<{ area?: string | string[] }> }) {
  const sp = await searchParams;
  const areaId = typeof sp.area === 'string' ? sp.area : null;
  const a = await app();
  const view = await banksView(a.db, a.student, a.now, { areaId });
  return (
    <Screen tone="day" minHeight={970} name="banks">
      <BackHeader href="/morning" title="Banks near you" />
      <BankFinder key={view.area.id} view={view} />
      <p style={{ margin: 'auto 20px 18px', fontSize: 14, lineHeight: 1.45, color: '#4C6569' }}>{view.footer}</p>
    </Screen>
  );
}
