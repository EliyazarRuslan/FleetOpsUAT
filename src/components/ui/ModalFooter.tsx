'use client';

import React from 'react';
import Button, { type Variant as ButtonVariant } from './Button';
import { useDialogClose } from './dialogClose';

interface ModalFooterProps {
  /** Primary action label, e.g. "Save", "Check in". */
  primaryLabel: string;
  /** Click handler — omit when the primary submits a form (`form`). */
  onPrimary?: () => void;
  /** id of the <form> the primary submits; makes it a submit button. */
  form?: string;
  primaryVariant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  /** Tooltip on the primary, e.g. why it is disabled. */
  primaryTitle?: string;
  /** Defaults to the dialog's guarded close (asks "Discard changes?" when dirty). */
  onCancel?: () => void;
  cancelLabel?: string;
  /** Hide Cancel for read-only views whose only action is the primary (the X closes). */
  showCancel?: boolean;
  /** Extra actions shown just left of the primary (e.g. "Save draft"). */
  secondary?: React.ReactNode;
  /** Line above the buttons, e.g. a `SubmitHint` listing missing fields. */
  hint?: React.ReactNode;
  /** id of the element that explains a disabled primary (aria-describedby). */
  primaryDescribedBy?: string;
}

/**
 * Standard dialog footer: Cancel on the left, primary action on the right.
 * Use inside `Modal`/`Dialog` `footer`. Cancel goes through the dialog's
 * `dirty` guard unless an explicit `onCancel` is given.
 */
export default function ModalFooter({
  primaryLabel, onPrimary, form, primaryVariant = 'primary', loading = false, disabled = false,
  primaryTitle, onCancel, cancelLabel = 'Cancel', showCancel = true, secondary, hint, primaryDescribedBy,
}: ModalFooterProps) {
  const dialogClose = useDialogClose();
  const cancel = onCancel ?? dialogClose ?? undefined;
  const buttons = (
    <div className={showCancel ? 'flex items-center justify-between gap-2' : 'flex items-center justify-end gap-2'} data-modal-footer>
      {showCancel && (
        <Button type="button" variant="command" onClick={cancel} disabled={loading}>
          {cancelLabel}
        </Button>
      )}
      <div className="flex items-center gap-2">
        {secondary}
        <Button
          type={form ? 'submit' : 'button'}
          form={form}
          variant={primaryVariant}
          onClick={onPrimary}
          loading={loading}
          disabled={disabled || loading}
          title={primaryTitle}
          aria-describedby={primaryDescribedBy}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
  if (!hint) return buttons;
  return (
    <div className="space-y-2">
      {hint}
      {buttons}
    </div>
  );
}
