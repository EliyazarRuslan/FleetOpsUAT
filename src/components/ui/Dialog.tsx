'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import Button from './Button';
import { FOCUS_RING } from './controlStates';
import { DialogCloseContext } from './dialogClose';

type DialogVariant = 'modal' | 'drawer-right' | 'drawer-left' | 'sheet-bottom';
type DialogSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

// Literal class strings (Tailwind only sees whole class names in source).
const sizeClasses: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};
const smSizeClasses: Record<DialogSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  full: 'sm:max-w-6xl',
};

// Variant → outer container placement.
const CONTAINER_CLASSES: Record<DialogVariant, string> = {
  modal: 'items-center justify-center p-4',
  'drawer-right': 'justify-end',
  'drawer-left': 'justify-start',
  'sheet-bottom': 'sm:items-center sm:justify-center sm:p-4 items-end',
};

// Variant → panel shape. Modal-like variants take the width + overflow rules.
// A drawer honours `size` when given (S/M/L widths), else keeps its default.
function panelVariantClass(variant: DialogVariant, size: DialogSize | undefined, panelOverflow: string): string {
  const maxW = sizeClasses[size ?? 'md'];
  const smMaxW = smSizeClasses[size ?? 'md'];
  const classes: Record<DialogVariant, string> = {
    modal: `w-full ${maxW} max-h-[90dvh] ${panelOverflow} rounded-2xl dashboard:rounded-lg`,
    'drawer-right': `size-full ${size ? smMaxW : 'sm:max-w-md'} ${panelOverflow}`,
    'drawer-left': `size-full sm:max-w-xs ${panelOverflow}`,
    'sheet-bottom': `w-full ${smMaxW} dashboard:max-sm:max-h-[92dvh] sm:max-h-[90dvh] ${panelOverflow} rounded-t-2xl sm:rounded-2xl dashboard:max-sm:rounded-t-lg dashboard:sm:rounded-lg mt-auto sm:mt-0`,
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
  /**
   * Unsaved input is present. Escape, backdrop, the X and a footer Cancel
   * (via `ModalFooter`) then ask "Discard changes?" before closing.
   */
  dirty?: boolean;
}

/** Standardized header band: slot content + close button. */
function DialogHeader({ header, onClose }: { header: React.ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4 dashboard:[@media(max-height:24rem)]:py-2 border-b border-neutral-100 shrink-0">
      <div className="min-w-0 flex-1">{header}</div>
      <button
        type="button"
        onClick={onClose}
        className={cn(
          'kit-dialog-close shrink-0 p-1 dashboard:p-0 dashboard:inline-flex dashboard:items-center dashboard:justify-center',
          'dashboard:size-11 dashboard:-mx-2 dashboard:-my-1 dashboard:sm:size-9 dashboard:sm:-mx-1 dashboard:sm:pointer-coarse:size-11 dashboard:sm:pointer-coarse:-mx-2',
          'text-neutral-500 hover:text-ink transition-colors rounded-md hover:bg-neutral-100',
          FOCUS_RING,
        )}
        aria-label="Close"
      >
        <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

/** On legacy routes only dialogs with header/footer slots scroll inside the panel. */
export function DialogBody({ children, hasChrome = false }: { children: React.ReactNode; hasChrome?: boolean }) {
  return (
    <div data-testid="dialog-body" className={cn(
      hasChrome ? 'flex-1 overflow-y-auto' : 'contents dashboard:block dashboard:flex-1 dashboard:overflow-y-auto',
      'dashboard:min-h-0 dashboard:overscroll-contain dashboard:p-1 dashboard:-m-1',
    )}>
      {children}
    </div>
  );
}

/** "Discard changes?" confirmation shown over a dirty dialog. */
function DiscardChangesDialog({ open, onKeep, onDiscard }: { open: boolean; onKeep: () => void; onDiscard: () => void }) {
  return (
    <Dialog
      isOpen={open}
      onClose={onKeep}
      size="sm"
      ariaLabelledBy="discard-changes-title"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="command" onClick={onKeep}>Keep editing</Button>
          <Button variant="danger" onClick={onDiscard}>Discard</Button>
        </div>
      }
    >
      <div className="px-6 py-5">
        <h2 id="discard-changes-title" className="text-base font-semibold text-ink">Discard changes?</h2>
        <p className="mt-1.5 text-sm text-neutral-600">What you entered in this form will be lost.</p>
      </div>
    </Dialog>
  );
}

/** Body scroll lock + inert background siblings while open. */
function useModalBackground(isOpen: boolean, panelRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Mark all direct children of body as inert except dialog roots
    const bodyChildren = Array.from(document.body.children) as HTMLElement[];
    const previouslyInert = bodyChildren.filter(
      (el) => !el.contains(panelRef.current) && !el.hasAttribute('inert'),
    );
    for (const el of previouslyInert) el.setAttribute('inert', '');

    return () => {
      document.body.style.overflow = originalOverflow;
      for (const el of previouslyInert) el.removeAttribute('inert');
    };
  }, [isOpen, panelRef]);
}

/**
 * Accessible Dialog primitive — the one container behind every modal, drawer
 * and sheet. Prefer the `Modal` wrapper (`ui/modal.tsx`) for new dialogs: it
 * adds the standard title and size API; use Dialog directly only for custom
 * header content.
 *
 * Provides:
 * - Focus trap (Tab + Shift+Tab cycle inside); first form field focused on open
 * - Escape, backdrop click and the X close (guarded by `dirty`)
 * - Returns focus to opener on close
 * - aria-modal="true" + role="dialog"
 * - Body scroll lock while open
 * - Background siblings marked inert
 *
 * Variants:
 * - modal: centered, max-w-lg
 * - drawer-right: full-height right panel
 * - sheet-bottom: bottom-aligned on phones, centered modal sm+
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
  dirty = false,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!isOpen || !mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Every user-initiated close goes through here so `dirty` can intercept it.
  const requestClose = () => {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  // Focus trap + Escape close + focus restore (shared with the hand-rolled
  // modal overlays via the hook).
  // Active only once the portal has mounted, so initial focus can land inside.
  useFocusTrap(isOpen && mounted, panelRef, { onEscape: requestClose });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- intentional SSR-safe portal mount gate; server renders null, client mounts via createPortal — flicker is unavoidable and correct
  useEffect(() => {
    // SSR-safe portal mount flag.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate for this shared Dialog primitive
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate: server renders null, `mounted` flips after hydration so createPortal(document.body) runs client-side only; the extra mount render is intentional
  }, []);

  useModalBackground(isOpen, panelRef);

  if (!isOpen || !mounted) return null;

  const handleBackdrop = () => {
    if (!blockBackdropClose) requestClose();
  };

  // Variant container + panel classes
  const containerCls = cn('fixed inset-0 z-50 flex', CONTAINER_CLASSES[variant]);

  // When header or footer provided, inner content wrapper handles scroll —
  // panel itself must NOT scroll (else header+footer scroll away).
  const hasChrome = Boolean(header || footer);
  const panelOverflow = hasChrome ? 'overflow-hidden' : 'overflow-y-auto dashboard:min-h-0 dashboard:overscroll-contain';
  const panelDefaultCls = cn(
    'kit-dialog relative bg-surface-overlay shadow-[var(--shadow-overlay)] ring-1 ring-[var(--color-overlay-ring)] flex flex-col',
    panelVariantClass(variant, size, panelOverflow),
  );

  const portal = createPortal(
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
          <DialogCloseContext value={requestClose}>
            {header && <DialogHeader header={header} onClose={requestClose} />}
            {hasChrome ? (
              <div className="contents dashboard:flex dashboard:min-h-0 dashboard:flex-1 dashboard:flex-col dashboard:p-1">
                <DialogBody hasChrome>{children}</DialogBody>
              </div>
            ) : (
              children
            )}
            {footer && (
              <div className="shrink-0 border-t border-neutral-100 px-6 py-4 dashboard:[@media(max-height:24rem)]:py-1">
                {footer}
              </div>
            )}
          </DialogCloseContext>
        </div>
      </div>
    </>,
    document.body,
  );

  return (
    <>
      {portal}
      {dirty && (
        <DiscardChangesDialog
          open={confirmDiscard}
          onKeep={() => setConfirmDiscard(false)}
          onDiscard={() => {
            setConfirmDiscard(false);
            onClose();
          }}
        />
      )}
    </>
  );
}
