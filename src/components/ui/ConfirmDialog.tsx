'use client';

import React from 'react';
import Dialog from './Dialog';
import Button, { type Variant as ButtonVariant } from './Button';
import { cn } from '@/lib/utils';

type ConfirmVariant = 'danger' | 'warning' | 'info';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  loading?: boolean;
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

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'info',
  loading = false,
}: ConfirmDialogProps) {
  return (
    <Dialog isOpen={open} onClose={onClose} variant="modal" size="sm">
      <div className="p-6 space-y-4">
        <div className="flex gap-4">
          <div className={cn('shrink-0 mt-0.5', iconClasses[variant])}>
            {variantIcons[variant]}
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-neutral-900">{title}</h3>
            {description && (
              <p className="mt-1.5 text-sm text-neutral-500 leading-relaxed">{description}</p>
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="command" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={confirmButtonVariant[variant]}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
