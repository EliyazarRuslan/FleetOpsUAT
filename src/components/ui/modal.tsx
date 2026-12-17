'use client';

import React, { useId } from 'react';
import Dialog from './Dialog';
import LookupDraftScope from './form/LookupDraftScope';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** "Verb noun · PLATE" — build it with `modalTitle()` from `./dialogClose`. */
  title?: string;
  /** One short line under the title. */
  description?: React.ReactNode;
  /** S/M/L (`xl` kept for wide tables). */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** `dialog` = centred (bottom sheet on phones); `drawer` = right-side panel. */
  variant?: 'dialog' | 'drawer';
  /** Usually a `<ModalFooter>` (Cancel left, primary right). */
  footer?: React.ReactNode;
  /** Unsaved input: closing asks "Discard changes?" first. */
  dirty?: boolean;
  /** Turn off the body inset for tables and galleries. The focus gutter remains. */
  padded?: boolean;
  children: React.ReactNode;
}

/**
 * The standard modal. Use it for every new dialog or drawer:
 * header with title + X only (no extra "Close" button), body, optional
 * `ModalFooter`; Escape and backdrop close (guarded by `dirty`), first form
 * field focused on open, focus trapped and restored. Delegates to `Dialog`.
 */
export default function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  variant = 'dialog',
  footer,
  dirty,
  padded = true,
  children,
}: ModalProps) {
  const titleId = useId();
  const headerContent = title ? (
    <div className="min-w-0">
      <h2 id={titleId} className="section-title truncate">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-neutral-500">{description}</p>}
    </div>
  ) : undefined;

  // LookupDraftScope: lets SubmitHint say "Pick a plate from the list".
  return (
    <LookupDraftScope>
      <Dialog
        isOpen={open}
        onClose={onClose}
        variant={variant === 'drawer' ? 'drawer-right' : 'sheet-bottom'}
        size={size}
        ariaLabelledBy={title ? titleId : undefined}
        header={headerContent}
        footer={footer}
        dirty={dirty}
      >
        {/* The shared scrollport already contributes 4px on each side. */}
        {padded ? <div className={title || footer ? 'px-5 py-4' : 'px-6 py-5'}>{children}</div> : children}
      </Dialog>
    </LookupDraftScope>
  );
}
