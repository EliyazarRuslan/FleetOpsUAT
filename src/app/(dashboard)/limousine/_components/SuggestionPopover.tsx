'use client';

import { createContext, useContext, useRef, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CspDiv } from '@/components/security/Csp';
import { POPOVER_PANEL } from './popoverStyles';
import type { PopoverPosition } from './useAnchoredPopover';

const RETRY_SELECTOR = '[role="alert"] button:enabled';
const PopoverRef = createContext<RefObject<HTMLDivElement | null> | null>(null);

/** React focus events bubble through a portal, but native Tab order follows the DOM. */
export function SuggestionField({ children, className, onBlur }: {
  children: ReactNode;
  className: string;
  onBlur: (event: FocusEvent<HTMLDivElement>) => void;
}) {
  const popover = useRef<HTMLDivElement>(null);
  return (
    <div
      className={className}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && (event.currentTarget.contains(next) || popover.current?.contains(next))) return;
        onBlur(event);
      }}
      onClickCapture={(event) => {
        // A keyboard retry can disable or replace the focused button while fetching.
        const retry = popover.current?.querySelector(RETRY_SELECTOR);
        if (retry && retry === document.activeElement && event.target instanceof Node && retry.contains(event.target)) {
          event.currentTarget.querySelector('input')?.focus();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        const retry = popover.current?.querySelector<HTMLButtonElement>(RETRY_SELECTOR);
        if (!retry) return;
        const input = event.currentTarget.querySelector('input');
        if (event.target === input && !event.shiftKey) {
          event.preventDefault();
          retry.focus();
        } else if (event.target === retry) {
          // Continue forward from the field in form order, or Shift+Tab back to it.
          if (event.shiftKey) event.preventDefault();
          input?.focus();
        }
      }}
    >
      <PopoverRef value={popover}>{children}</PopoverRef>
    </div>
  );
}

/** Keep Retry and any cached matches together above the rest of the form. */
export default function SuggestionPopover({ position, children }: { position: PopoverPosition; children: ReactNode }) {
  const ref = useContext(PopoverRef);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <CspDiv
      ref={ref}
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
