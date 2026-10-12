'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/hooks/useFocusTrap';

type DialogVariant = 'modal' | 'drawer-right' | 'drawer-left' | 'sheet-bottom';
type DialogSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const sizeClasses: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

// Variant → outer container placement.
const CONTAINER_CLASSES: Record<DialogVariant, string> = {
  modal: 'items-center justify-center p-4',
  'drawer-right': 'justify-end',
  'drawer-left': 'justify-start',
  'sheet-bottom': 'sm:items-center sm:justify-center sm:p-4 items-end',
};

// Variant → panel shape. Modal-like variants take the width + overflow rules.
function panelVariantClass(variant: DialogVariant, modalMaxW: string, panelOverflow: string): string {
  const classes: Record<DialogVariant, string> = {
    modal: `w-full ${modalMaxW} max-h-[90dvh] ${panelOverflow} rounded-2xl`,
    'drawer-right': 'size-full sm:max-w-md overflow-y-auto',
    'drawer-left': 'size-full sm:max-w-xs overflow-y-auto',
    'sheet-bottom': `w-full sm:${modalMaxW} sm:max-h-[90dvh] ${panelOverflow} rounded-t-2xl sm:rounded-2xl mt-auto sm:mt-0`,
  };
  return classes[variant];
}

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

/** Standardized header band: slot content + close button. */
function DialogHeader({ header, onClose }: { header: React.ReactNode; onClose: () => void }) {
  return (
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
  );
}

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
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!isOpen || !mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);

  // Focus trap + Escape close + focus restore (shared with the hand-rolled
  // modal overlays via the hook).
  // Active only once the portal has mounted, so initial focus can land inside.
  useFocusTrap(isOpen && mounted, panelRef, { onEscape: onClose });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- intentional SSR-safe portal mount gate; server renders null, client mounts via createPortal — flicker is unavoidable and correct
  useEffect(() => {
    // SSR-safe portal mount flag.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate for this shared Dialog primitive
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate: server renders null, `mounted` flips after hydration so createPortal(document.body) runs client-side only; the extra mount render is intentional
  }, []);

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

  if (!isOpen || !mounted) return null;

  const handleBackdrop = () => {
    if (!blockBackdropClose) onClose();
  };

  // Variant container + panel classes
  const containerCls = cn('fixed inset-0 z-50 flex', CONTAINER_CLASSES[variant]);

  const modalMaxW = size ? sizeClasses[size] : 'max-w-lg';

  // When header or footer provided, inner content wrapper handles scroll —
  // panel itself must NOT scroll (else header+footer scroll away).
  const hasChrome = Boolean(header || footer);
  const panelOverflow = hasChrome ? 'overflow-hidden' : 'overflow-y-auto';
  const panelDefaultCls = cn(
    'relative bg-white shadow-2xl flex flex-col',
    panelVariantClass(variant, modalMaxW, panelOverflow),
  );

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/40" onClick={handleBackdrop} aria-hidden />
      {/* The container sits above the backdrop, so a click on its empty area IS
          the backdrop click. Stop it bubbling (through the portal) to React
          ancestors such as a clickable table row. */}
      <div role="presentation" className={containerCls} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) handleBackdrop(); }}>
        <div
          ref={panelRef}
          // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- this primitive already provides what native <dialog> would (role/aria-modal, focus trap, Escape, focus restore, scroll lock, inert background, portal); converting risks top-layer vs z-index layering and the imperative showModal() API across every consumer
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className={cn(panelDefaultCls, className)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Escape and Tab must reach the focus trap's document listener
            // (close + focus cycling); everything else stays inside the panel.
            if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
          }}
        >
          {header && <DialogHeader header={header} onClose={onClose} />}
          {hasChrome ? (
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
