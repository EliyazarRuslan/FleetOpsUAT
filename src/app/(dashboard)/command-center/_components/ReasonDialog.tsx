'use client';

import { useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface ReasonDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** Danger = red confirm (cancel scope / failed); default gold. */
  tone?: 'danger' | 'primary';
  /** Optional second confirm action (e.g. "Accident?") — same required
   *  reason, different follow-through. */
  secondaryLabel?: string;
  onSecondary?: (reason: string) => void;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Confirm popup that requires a reason before a sensitive job action
 *  (cancel scope / reassign CCR / mark failed) goes through.
 *
 *  Body composition (Textarea + Button) matches customer-charges/ReasonDialog.
 *  The overlay shell stays bespoke rather than using the shared Dialog: this
 *  dialog is opened on top of the job modals' own z-50 overlays and must sit at
 *  z-60 in the same stacking context, which Dialog's portal + inert-siblings
 *  behaviour would not preserve. */
export default function ReasonDialog({ title, message, confirmLabel, tone = 'primary', secondaryLabel, onSecondary, onConfirm, onCancel }: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  const backdropRef = useRef<HTMLDivElement>(null);
  const ready = reason.trim().length >= 3;
  useFocusTrap(true, backdropRef, { onEscape: onCancel });

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === backdropRef.current) onCancel(); }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- stacks above the job modals' custom overlays (z-60 over their z-50); a native <dialog>'s top-layer would escape that stacking contract — matches CreateJobModal's suppressed overlay rationale
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-sm rounded-2xl bg-surface-raised p-5 shadow-2xl animate-fade-in">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-1 text-xs text-neutral-500">{message}</p>
        <Textarea
          id="reason-dialog-input"
          label="Reason"
          required
          rows={3}
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why? (required)"
          className="mt-4"
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          {secondaryLabel && onSecondary && (
            <Button
              variant="warning"
              size="sm"
              disabled={!ready}
              onClick={() => onSecondary(reason.trim())}
              title="Mark FAILED and replicate this job into Recoveries as an accident case"
            >
              {secondaryLabel}
            </Button>
          )}
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="sm"
            disabled={!ready}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
