'use client';

// The only script on the link page. It reads the phone's time zone so that, if a
// call is offered later, the times make sense. The page says so before it is sent.
import { useSyncExternalStore } from 'react';

const never = () => () => {};

function zone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

export function TimeZoneField() {
  const tz = useSyncExternalStore(never, zone, () => '');
  return <input type="hidden" name="tz" value={tz} />;
}
