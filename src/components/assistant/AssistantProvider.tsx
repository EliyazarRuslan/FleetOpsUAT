'use client';

/**
 * AssistantProvider — open/closed state of the docked assistant panel.
 *
 * Lives in the dashboard layout so the panel survives navigation, and is
 * mirrored to localStorage so it survives reloads.
 *
 * Overlay coordination: the panel is NOT an OverlayProvider slot. Opening it
 * clears the active overlay (open popovers close), but a popover opening does
 * not close it — docked at lg+ it is part of the layout, not a popover, and
 * below lg the full-screen sheet covers the top bar so no popover can open.
 */

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useOverlay } from '@/components/providers/useOverlay';
import { ASSISTANT_OPEN_KEY, readStored, writeStored } from './assistantTabs';
import { AssistantContext, COMPOSER_SELECTOR } from './useAssistant';
import { matchesDesktop } from './useIsDesktop';

/**
 * Restore a persisted open panel only where it docks (lg+). Below lg it would
 * reopen as a full-screen modal sheet over the page the user navigated to.
 */
const readOpen = () => readStored(ASSISTANT_OPEN_KEY) === '1' && matchesDesktop();

export function AssistantProvider({ children }: { children: ReactNode }) {
  // The dashboard shell renders only after the client-side /me probe, so a
  // lazy localStorage read cannot cause a hydration mismatch.
  const [open, setOpen] = useState(readOpen);
  const { setActiveOverlay } = useOverlay();
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => {
    writeStored(ASSISTANT_OPEN_KEY, '0');
    // Commit the unmount first so focus is not restored into a removed node.
    flushSync(() => setOpen(false));
    triggerRef.current?.focus();
  }, []);

  const toggle = useCallback(() => {
    if (open) {
      close();
      return;
    }
    writeStored(ASSISTANT_OPEN_KEY, '1');
    setActiveOverlay(null);
    flushSync(() => setOpen(true));
    document.querySelector<HTMLElement>(COMPOSER_SELECTOR)?.focus();
  }, [open, close, setActiveOverlay]);

  const value = useMemo(() => ({ open, toggle, close, triggerRef }), [open, toggle, close]);

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}
