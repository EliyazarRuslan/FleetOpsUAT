'use client';

/**
 * OverlayProvider — mutually-exclusive overlay coordinator.
 *
 * Tracks a single active overlay across the app so that opening one
 * (chat bubble, account menu, backlog drawer, etc.) automatically
 * signals the others to close. Consumers keep their own local state
 * for rendering; this context is coordination-only.
 */

import {
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { OverlayContext, type OverlayName } from './useOverlay';

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [activeOverlay, setActive] = useState<OverlayName>(null);

  const setActiveOverlay = useCallback((name: OverlayName) => {
    setActive(name);
  }, []);

  const value = useMemo(
    () => ({ activeOverlay, setActiveOverlay }),
    [activeOverlay, setActiveOverlay],
  );

  return (
    <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>
  );
}

