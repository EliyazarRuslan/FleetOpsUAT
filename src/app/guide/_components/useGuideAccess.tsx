'use client';

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { useNavAccess, visibleNavItems } from '@/components/layout/useVisibleNav';
import type { Role } from '@/types/auth';
import { GUIDE_MODULES } from '../_content/registry';
import type { GuideModule } from '../_content/types';
import { guideModulesFor } from '../_lib/access';

export interface GuideAccess {
  roles: Role[];
  name: string;
  visibleHrefs: Set<string>;
  showAll: boolean;
  setShowAll(v: boolean): void;
  modules: GuideModule[];
}

const SHOW_ALL_KEY = 'fleetops.guide.showAll';

const GuideAccessContext = createContext<GuideAccess | null>(null);

function readShowAll(): boolean {
  try {
    return window.localStorage.getItem(SHOW_ALL_KEY) === '1';
  } catch {
    return false;
  }
}

function writeShowAll(value: boolean): void {
  try {
    window.localStorage.setItem(SHOW_ALL_KEY, value ? '1' : '0');
  } catch {
    // Storage can be blocked (private window); the switch still works for this visit.
  }
}

const listeners = new Set<() => void>();
function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function GuideAccessProvider({
  user,
  children,
}: {
  user: { full_name: string; roles: Role[] };
  children: ReactNode;
}) {
  const { data } = useNavAccess();
  // Server snapshot is false so hydration matches; the stored choice applies right after.
  const stored = useSyncExternalStore(subscribe, readShowAll, () => false);
  const [override, setOverride] = useState<boolean | null>(null);
  const showAll = override ?? stored;

  const setShowAll = useCallback((value: boolean) => {
    setOverride(value);
    writeShowAll(value);
    listeners.forEach((l) => l());
  }, []);

  const value = useMemo<GuideAccess>(() => {
    const visibleHrefs = new Set(visibleNavItems(NAV_ITEMS, data, user.roles).map((i) => i.href));
    return {
      roles: user.roles,
      name: user.full_name,
      visibleHrefs,
      showAll,
      setShowAll,
      modules: guideModulesFor(GUIDE_MODULES, visibleHrefs, showAll),
    };
  }, [data, user.roles, user.full_name, showAll, setShowAll]);

  return <GuideAccessContext.Provider value={value}>{children}</GuideAccessContext.Provider>;
}

export function useGuideAccess(): GuideAccess {
  const ctx = useContext(GuideAccessContext);
  if (!ctx) throw new Error('useGuideAccess must be used inside GuideAccessProvider');
  return ctx;
}
