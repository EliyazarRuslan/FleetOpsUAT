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
  /** Body padding; turn off for edge-to-edge content (tables, galleries). */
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
      <h2 id={titleId} className="truncate text-base font-semibold text-charcoal">{title}</h2>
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
        {padded ? <div className="px-6 py-5">{children}</div> : children}
      </Dialog>
    </LookupDraftScope>
  );
}
