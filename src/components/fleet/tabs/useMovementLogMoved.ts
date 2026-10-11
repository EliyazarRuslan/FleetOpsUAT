'use client';

import { useModulePermissions } from '@/hooks/useModulePermissions';

export const MOVEMENT_TAB = 'movement-history';
const NONE: readonly string[] = [];
const MOVED: readonly string[] = [MOVEMENT_TAB];

/**
 * The fleet-wide movement log lives on Vehicle History now. People who can
 * open Vehicle History see it there; everyone else keeps the Fleet tab, so
 * nobody loses access.
 */
export function useMovementLogMoved() {
  const history = useModulePermissions('vehicle-history');
  const moved = history.loaded && history.canView;
  return { moved, hiddenTabIds: moved ? MOVED : NONE };
}
