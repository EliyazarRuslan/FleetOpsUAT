'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { todaySg } from '@/lib/sgTime';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Board date with deep-link support: /command-center?date=YYYY-MM-DD (e.g.
 * from the SLA breach banner). Same-route navigation (banner rendered on this
 * page) updates the param without remounting — state is adjusted during
 * render to follow it.
 */
export function useDateDeepLink() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const dateParam = searchParams.get('date');
  const validDateParam = dateParam && ISO_DATE_RE.test(dateParam) ? dateParam : null;
  const [date, setDate] = useState(() => validDateParam ?? todaySg());
  const [seenDateParam, setSeenDateParam] = useState(validDateParam);
  if (validDateParam !== seenDateParam) {
    setSeenDateParam(validDateParam);
    if (validDateParam) setDate(validDateParam);
  }
  return { date, setDate };
}
