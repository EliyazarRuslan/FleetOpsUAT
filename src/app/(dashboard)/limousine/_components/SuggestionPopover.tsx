'use client';

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CspDiv } from '@/components/security/Csp';
import { POPOVER_PANEL } from './popoverStyles';
import type { PopoverPosition } from './useAnchoredPopover';

/** Keep Retry and any cached matches together above the rest of the form. */
export default function SuggestionPopover({ position, children }: { position: PopoverPosition; children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <CspDiv
      className={`fixed z-[1000] max-h-64 ${POPOVER_PANEL}`}
      style={{ left: position.left, top: position.top, width: position.width }}
      onMouseDownCapture={(event) => {
        // A button taking focus would close the search before click fires.
        if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
      }}
    >
      {children}
    </CspDiv>,
    document.body,
  );
}
