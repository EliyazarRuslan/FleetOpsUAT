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
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type OverlayName = 'chat' | 'account' | 'backlog' | null;

interface OverlayContextValue {
  activeOverlay: OverlayName;
  setActiveOverlay: (name: OverlayName) => void;
}

const OverlayContext = createContext<OverlayContextValue>({
  activeOverlay: null,
  setActiveOverlay: () => {},
});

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

export function useOverlay(): OverlayContextValue {
  return useContext(OverlayContext);
}
