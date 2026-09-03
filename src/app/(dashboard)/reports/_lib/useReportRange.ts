'use client';

import { useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { currentMonth } from './format';

/**
 * Date range for a report dashboard. The range lives in the URL so a dashboard
 * is shareable. When someone lands here without one, use the current month in
 * memory — no redirect; the URL gains explicit dates only once the reader
 * changes the range.
 */
export function useReportRange() {
  // Web API method bindings need `this`; destructuring would throw at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();

  const urlFrom = searchParams.get('from');
  const urlTo = searchParams.get('to');
  const defaultMonth = useMemo(() => currentMonth(), []);
  const from = urlFrom && urlTo ? urlFrom : defaultMonth.from;
  const to = urlFrom && urlTo ? urlTo : defaultMonth.to;

  const setRange = useCallback(
    (next: { from: string; to: string }) => {
      router.replace(`?${new URLSearchParams(next)}`, { scroll: false });
    },
    [router],
  );

  const rangeInvalid = from > to;

  return { from, to, rangeInvalid, setRange };
}
