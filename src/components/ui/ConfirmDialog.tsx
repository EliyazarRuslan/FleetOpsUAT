'use client';

import React, { useId, useState } from 'react';
import Dialog, { DialogBody } from './Dialog';
import { CONTROL_CLS } from './form/controlStyles';
import Button, { type Variant as ButtonVariant } from './Button';
import { cn } from '@/lib/utils';

type ConfirmVariant = 'danger' | 'warning' | 'info';

export interface ConfirmResult {
  /** Trimmed reason text; '' when no reason field is shown. */
  reason: string;
}

interface ReasonField {
  label: string;
  placeholder?: string;
  /** Default true: the action stays disabled until a reason is entered. */
  required?: boolean;
  /** Minimum trimmed length (e.g. an audited override reason); shown as a hint. */
  minLength?: number;
  /** Maximum length; the textarea stops accepting text past it. */
  maxLength?: number;
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (result: ConfirmResult) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  loading?: boolean;
  /** Ask for a reason (e.g. "Resolve case"); it is passed to onConfirm. */
  reason?: ReasonField;
  /** Exact phrase the user must type before a destructive action is enabled. */
  typedConfirmation?: string;
  /** Extra content between the description and the buttons (e.g. a message preview). */
  children?: React.ReactNode;
}

// Icon tint per variant, on the shared status tokens. The confirm button
// itself defers to Button's variant palette so there is one source of truth
// for destructive/caution weighting across the app.
const iconClasses: Record<ConfirmVariant, string> = {
  danger: 'text-[var(--status-danger-fg)]',
  warning: 'text-[var(--status-warning-fg)]',
  info: 'text-[var(--status-info-fg)]',
};

const confirmButtonVariant: Record<ConfirmVariant, ButtonVariant> = {
  danger: 'danger',
  warning: 'warning',
  info: 'primary',
};

const WarningTriangleIcon = (
  <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
  </svg>
);

const variantIcons: Record<ConfirmVariant, React.ReactNode> = {
  danger: WarningTriangleIcon,
  warning: WarningTriangleIcon,
  info: (
    <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
    </svg>
  ),
};

const FIELD_CLASS = cn(CONTROL_CLS, 'kit-confirm-field py-2');

type BodyProps = Omit<ConfirmDialogProps, 'open'> & { titleId: string };

/**
 * Dialog body. Rendered only while the dialog is open, so the reason and typed
 * phrase start empty on every open without any reset effect.
 */
function ConfirmBody({
  titleId, onClose, onConfirm, title, description, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  variant = 'info', loading = false, reason, typedConfirmation, children,
}: BodyProps) {
  const [reasonText, setReasonText] = useState('');
  const [typed, setTyped] = useState('');
  const reasonMissing = Boolean(reason && reason.required !== false && reasonText.trim().length < Math.max(1, reason.minLength ?? 1));
  const phraseMissing = Boolean(typedConfirmation && typed !== typedConfirmation);

  return (
    <div className="p-6 dashboard:flex dashboard:min-h-0 dashboard:flex-col dashboard:[@media(max-height:24rem)]:py-2">
      <div className="flex shrink-0 gap-4">
        {/* The legacy description starts below the title, independent of the icon's inset. */}
        <div className={cn(
          'shrink-0',
          description ? 'relative top-0.5 dashboard:top-auto dashboard:mt-0.5' : 'mt-0.5',
          iconClasses[variant],
        )}>{variantIcons[variant]}</div>
        <h3 id={titleId} className="min-w-0 text-base font-semibold text-ink">{title}</h3>
      </div>
      <DialogBody>
        <div className={cn('space-y-4', !description && 'pt-4 empty:pt-0')}>
          {description && <p className="mt-1.5 pl-10 text-sm text-neutral-500 leading-relaxed">{description}</p>}
          {children}
          {reason && (
            <label className="block space-y-1.5 text-sm font-medium text-ink">
              <span>{reason.label}</span>
              <textarea
                rows={3}
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                placeholder={reason.placeholder}
                maxLength={reason.maxLength}
                className={cn(FIELD_CLASS, 'h-auto')}
              />
              {reason.minLength ? (
                <span className="block text-xs font-normal text-neutral-500">
                  {reason.maxLength ? `${reason.minLength}–${reason.maxLength} characters` : `At least ${reason.minLength} characters`}
                </span>
              ) : null}
            </label>
          )}
          {typedConfirmation && (
            <label className="block space-y-1.5 text-sm font-medium text-ink">
              <span>Type {typedConfirmation} to confirm</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={FIELD_CLASS} />
            </label>
          )}
        </div>
      </DialogBody>
      <div className="flex shrink-0 flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-6 dashboard:[@media(max-height:24rem)]:pt-2">
        <Button variant="command" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
        <Button
          variant={confirmButtonVariant[variant]}
          onClick={() => onConfirm({ reason: reasonText.trim() })}
          loading={loading}
          disabled={reasonMissing || phraseMissing}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}

export default function ConfirmDialog({ open, ...body }: ConfirmDialogProps) {
  // The title names the dialog, so screen readers announce what is being confirmed.
  const titleId = useId();
  return (
    <Dialog isOpen={open} onClose={body.onClose} variant="modal" size="sm" ariaLabelledBy={titleId} className="dashboard:overflow-hidden">
      <ConfirmBody {...body} titleId={titleId} />
    </Dialog>
  );
}
