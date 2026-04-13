'use client';

import { useEffect, useRef, useCallback } from 'react';
import { cn } from '@/lib/utils';

type DialogVariant = 'modal' | 'drawer-right' | 'drawer-left' | 'sheet-bottom';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  variant?: DialogVariant;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: React.ReactNode;
  className?: string;
  /** Disable backdrop click to close (for forms with unsaved data) */
  blockBackdropClose?: boolean;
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
  ariaLabel,
  ariaLabelledBy,
  children,
  className,
  blockBackdropClose,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousActive = useRef<HTMLElement | null>(null);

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

  useEffect(() => {
    if (!isOpen) return;
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleKeyDown]);

  if (!isOpen) return null;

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

  const panelDefaultCls = cn(
    'relative bg-white shadow-2xl flex flex-col',
    variant === 'modal' && 'w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl',
    variant === 'drawer-right' && 'h-full w-full sm:max-w-md overflow-y-auto',
    variant === 'drawer-left' && 'h-full w-full sm:max-w-xs overflow-y-auto',
    variant === 'sheet-bottom' && 'w-full sm:max-w-lg sm:max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl mt-auto sm:mt-0',
  );

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={handleBackdrop} aria-hidden />
      <div className={containerCls}>
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={cn(panelDefaultCls, className)}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      </div>
    </>
  );
}
