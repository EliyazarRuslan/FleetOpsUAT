'use client';

import { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SECTION_ALIASES, SETTINGS_NAV } from '../_components/settingsNav';

const DEFAULT_SECTION = 'users';

/** Alias-resolved, known section id from `?section=`, or null. */
function sectionFromParam(raw: string | null): string | null {
  if (!raw) return null;
  const resolved = SECTION_ALIASES[raw] ?? raw;
  return SETTINGS_NAV.some((item) => item.id === resolved) ? resolved : null;
}

/**
 * Active Settings section with deep-link support: /settings?section=ai-providers
 * (Audit Log filter links, the assistant's AI Providers link). A same-route
 * navigation changes the param without remounting, so state follows it during
 * render (previous-value pattern, as in useDateDeepLink). Nav clicks switch at
 * once and mirror the choice into the URL, so following the same link again
 * still counts as a change.
 */
export function useSectionDeepLink(): [string, (id: string) => void] {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const param = sectionFromParam(searchParams.get('section'));
  const [section, setSection] = useState(() => param ?? DEFAULT_SECTION);
  const [seenParam, setSeenParam] = useState(param);
  if (param !== seenParam) {
    setSeenParam(param);
    if (param) setSection(param);
  }

  const select = useCallback((id: string) => {
    setSection(id);
    router.replace(`?section=${encodeURIComponent(id)}`, { scroll: false });
  }, [router]);

  return [section, select];
}
