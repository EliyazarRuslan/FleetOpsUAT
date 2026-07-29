'use client';

import { useRef, useState } from 'react';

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
 *  (cancel scope / reassign CCR / mark failed) goes through. */
export default function ReasonDialog({ title, message, confirmLabel, tone = 'primary', secondaryLabel, onSecondary, onConfirm, onCancel }: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  const backdropRef = useRef<HTMLDivElement>(null);
  const ready = reason.trim().length >= 3;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === backdropRef.current) onCancel(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- stacks above the job modals' custom overlays (z-60 over their z-50); a native <dialog>'s top-layer would escape that stacking contract — matches CreateJobModal's suppressed overlay rationale
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl animate-fade-in">
        <h3 className="text-sm font-semibold text-charcoal">{title}</h3>
        <p className="mt-1 text-xs text-neutral-500">{message}</p>
        <label className="label-th mt-4 mb-1 block" htmlFor="reason-dialog-input">
          Reason <span className="text-red-500" aria-hidden>*</span>
        </label>
        <textarea
          id="reason-dialog-input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          autoFocus
          placeholder="Why? (required)"
          className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none resize-y"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="interactive rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600"
          >
            Cancel
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              disabled={!ready}
              onClick={() => onSecondary(reason.trim())}
              title="Mark FAILED and replicate this job into Recoveries as an accident case"
              className="interactive rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            disabled={!ready}
            onClick={() => onConfirm(reason.trim())}
            className={`interactive rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${
              tone === 'danger' ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-[var(--color-primary)] text-black hover:bg-[var(--color-primary-dark)]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
