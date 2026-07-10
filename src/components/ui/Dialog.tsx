'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

type DialogVariant = 'modal' | 'drawer-right' | 'drawer-left' | 'sheet-bottom';
type DialogSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const sizeClasses: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  variant?: DialogVariant;
  /** Controls max-width of the modal panel */
  size?: DialogSize;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: React.ReactNode;
  className?: string;
  /** Disable backdrop click to close (for forms with unsaved data) */
  blockBackdropClose?: boolean;
  /** Standardized header slot — rendered at the top with border-b */
  header?: React.ReactNode;
  /** Standardized footer slot — rendered at the bottom with border-t */
  footer?: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Accessible Dialog primitive.
 *
 * Provides:
 * - Focus trap (Tab + Shift+Tab cycle inside)
 * - Escape closes
 * - Returns focus to opener on close
 * - aria-modal="true" + role="dialog"
 * - Body scroll lock while open
 * - Background siblings marked inert
 *
 * Variants:
 * - modal: centered, max-w-lg
 * - drawer-right: full-height right panel
 * - sheet-bottom: full-screen mobile, centered modal sm+ (per existing NewJobModal pattern)
 */
export default function Dialog({
  isOpen,
  onClose,
  variant = 'modal',
  size,
  ariaLabel,
  ariaLabelledBy,
  children,
  className,
  blockBackdropClose,
  header,
  footer,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousActive = useRef<HTMLElement | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!isOpen || !mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- intentional SSR-safe portal mount gate; server renders null, client mounts via createPortal — flicker is unavoidable and correct
  useEffect(() => {
    // SSR-safe portal mount flag.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate for this shared Dialog primitive
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate: server renders null, `mounted` flips after hydration so createPortal(document.body) runs client-side only; the extra mount render is intentional
  }, []);

  // Capture previously focused element when opening
  useEffect(() => {
    if (!isOpen) return;
    previousActive.current = document.activeElement as HTMLElement | null;

    return () => {
      // Restore focus to the trigger on close
      previousActive.current?.focus?.();
    };
  }, [isOpen]);

  // Body scroll lock + inert background siblings
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Mark all direct children of body as inert except dialog roots
    const bodyChildren = Array.from(document.body.children) as HTMLElement[];
    const previouslyInert: HTMLElement[] = [];
    for (const el of bodyChildren) {
      if (el.contains(panelRef.current)) continue;
      if (!el.hasAttribute('inert')) {
        el.setAttribute('inert', '');
        previouslyInert.push(el);
      }
    }

    return () => {
      document.body.style.overflow = originalOverflow;
      for (const el of previouslyInert) el.removeAttribute('inert');
    };
  }, [isOpen]);

  // Initial focus on first focusable child
  useEffect(() => {
    if (!isOpen || !panelRef.current) return;
    const first = panelRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    first?.focus();
  }, [isOpen]);

  // Escape close + focus trap
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;

      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => !el.hasAttribute('disabled'));
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [isOpen, onClose],
  );

  // Keep the latest handler in a ref so the keydown subscription doesn't
  // re-bind on every render — the listener reads `handlerRef.current` instead.
  const handlerRef = useRef(handleKeyDown);
  // eslint-disable-next-line react-hooks/refs -- pre-existing pattern; flagged after react-hooks plugin bump
  handlerRef.current = handleKeyDown;

  useEffect(() => {
    if (!isOpen) return;
    const listener = (e: KeyboardEvent) => handlerRef.current(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [isOpen]);

  if (!isOpen || !mounted) return null;

  const handleBackdrop = () => {
    if (!blockBackdropClose) onClose();
  };

  // Variant container + panel classes
  const containerCls = cn(
    'fixed inset-0 z-50 flex',
    variant === 'modal' && 'items-center justify-center p-4',
    variant === 'drawer-right' && 'justify-end',
    variant === 'drawer-left' && 'justify-start',
    variant === 'sheet-bottom' && 'sm:items-center sm:justify-center sm:p-4 items-end',
  );

  const modalMaxW = size ? sizeClasses[size] : 'max-w-lg';

  // When header or footer provided, inner content wrapper handles scroll —
  // panel itself must NOT scroll (else header+footer scroll away).
  const hasChrome = Boolean(header || footer);
  const panelOverflow = hasChrome ? 'overflow-hidden' : 'overflow-y-auto';
  const panelDefaultCls = cn(
    'relative bg-white shadow-2xl flex flex-col',
    variant === 'modal' && `w-full ${modalMaxW} max-h-[90dvh] ${panelOverflow} rounded-2xl`,
    variant === 'drawer-right' && 'size-full sm:max-w-md overflow-y-auto',
    variant === 'drawer-left' && 'size-full sm:max-w-xs overflow-y-auto',
    variant === 'sheet-bottom' && `w-full sm:${modalMaxW} sm:max-h-[90dvh] ${panelOverflow} rounded-t-2xl sm:rounded-2xl mt-auto sm:mt-0`,
  );

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={handleBackdrop} aria-hidden />
      <div className={containerCls}>
        <div
          ref={panelRef}
          // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- this primitive already provides what native <dialog> would (role/aria-modal, focus trap, Escape, focus restore, scroll lock, inert background, portal); converting risks top-layer vs z-index layering and the imperative showModal() API across every consumer
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={cn(panelDefaultCls, className)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {header && (
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-neutral-100 shrink-0">
              <div className="min-w-0 flex-1">{header}</div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 text-neutral-400 hover:text-neutral-600 transition-colors p-1 rounded-lg hover:bg-neutral-100"
                aria-label="Close"
              >
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}
          {header || footer ? (
            <div className="flex-1 overflow-y-auto">{children}</div>
          ) : (
            children
          )}
          {footer && (
            <div className="shrink-0 border-t border-neutral-100 px-6 py-4">
              {footer}
            </div>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
