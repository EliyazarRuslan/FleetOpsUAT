'use client';

import { useState } from 'react';
import type { DetailingResponse } from './types';

/**
 * Active search must actually SHOW its hits: when exactly one job matches,
 * auto-expand its detail row. Adjust-state-during-render with a seen-guard
 * (same pattern as the date deep-link) so it fires once per result set.
 * Returns whether a search is active (the page also forces slot panels open).
 */
export function useSearchAutoExpand(
  search: string,
  detail: DetailingResponse['data'] | undefined,
  setExpandedId: (id: string | null) => void,
): boolean {
  const searchActive = search.trim() !== '';
  const searchHits = searchActive && detail ? Object.values(detail.slots).flat() : [];
  const soleHitId = searchHits.length === 1 ? searchHits[0].id : null;
  const [seenSoleHit, setSeenSoleHit] = useState<string | null>(null);
  if (soleHitId !== seenSoleHit) {
    setSeenSoleHit(soleHitId);
    if (soleHitId) setExpandedId(soleHitId);
  }
  return searchActive;
}
