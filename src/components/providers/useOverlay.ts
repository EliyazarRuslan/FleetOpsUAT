/* Overlay coordination context + consumer hook — separate from
 * OverlayProvider.tsx so the provider file exports only a component
 * (React Fast Refresh boundary). */

import { createContext, use } from 'react';

export type OverlayName = 'chat' | 'account' | 'backlog' | 'theme' | 'search' | null;

export interface OverlayContextValue {
  activeOverlay: OverlayName;
  setActiveOverlay: (name: OverlayName) => void;
}

export const OverlayContext = createContext<OverlayContextValue>({
  activeOverlay: null,
  setActiveOverlay: () => {},
});

export function useOverlay(): OverlayContextValue {
  return use(OverlayContext);
}
