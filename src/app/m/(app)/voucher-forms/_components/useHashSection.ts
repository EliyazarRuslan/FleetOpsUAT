'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { sectionAnchorId, sectionKeyOfHash } from './voucherLegs';

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

const readHash = (): string => window.location.hash;
const NO_HASH = (): string => '';

/**
 * The section the URL hash names (`#voucher-section-<key>`, the job page's
 * sign-gate link), or null. An external store: the router puts the new URL in
 * place after the first commit, and the store picks it up then.
 */
export function useHashSectionKey(): string | null {
  return sectionKeyOfHash(useSyncExternalStore(subscribeHash, readHash, NO_HASH));
}

/** Scroll the section's card into view once it is on screen (`visible`) — once per section named. */
export function useScrollToSection(sectionKey: string | null, visible: boolean): void {
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!sectionKey || !visible || done.current === sectionKey) return;
    const card = document.getElementById(sectionAnchorId(sectionKey));
    if (!card) return;
    done.current = sectionKey;
    card.scrollIntoView({ block: 'start' });
  }, [sectionKey, visible]);
}
