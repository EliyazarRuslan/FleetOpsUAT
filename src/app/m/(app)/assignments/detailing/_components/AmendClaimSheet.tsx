'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { NUM_DETAIL_OPTIONS } from './constants';
import type { useAmendClaim } from '../_lib/useAmendClaim';

/** Server rule (amend endpoint schema): changeReason is 10..500 characters. */
const AMEND_REASON_MIN = 10;
const AMEND_REASON_MAX = 500;

export interface AmendClaimPatch {
  numberOfDetail: number;
  changeReason: string;
}

interface AmendClaimSheetProps {
  open: boolean;
  /** The effective report's filed figures — the sheet defaults to them. */
  current: { numberOfDetail: number };
  onClose: () => void;
  onSubmit: (patch: AmendClaimPatch) => void | Promise<void>;
  submitting: boolean;
  /** Server/queue error to show inline (e.g. "already amended"). */
  error: string | null;
}

/** "7 more characters needed" until the floor is met, then "23/500". */
function reasonCounter(trimmedLength: number): string {
  const missing = AMEND_REASON_MIN - trimmedLength;
  if (missing > 0) return `${missing} more character${missing === 1 ? '' : 's'} needed`;
  return `${trimmedLength}/${AMEND_REASON_MAX}`;
}

/**
 * Bottom sheet that lets the CCR correct the No. of Detail on a filed visit.
 * The change supersedes the filed report server-side and is recorded with
 * the reason for the approver — so a reason is mandatory and the count must
 * actually differ from what was filed.
 */
export default function AmendClaimSheet({
  open,
  current,
  onClose,
  onSubmit,
  submitting,
  error,
}: AmendClaimSheetProps) {
  const [count, setCount] = useState(String(current.numberOfDetail));
  const [reason, setReason] = useState('');

  const nextCount = Number(count);
  const trimmedReason = reason.trim();
  const changed = Number.isInteger(nextCount) && nextCount !== current.numberOfDetail;
  const reasonOk = trimmedReason.length >= AMEND_REASON_MIN;
  const canSave = changed && reasonOk && !submitting;
  const filedLabel = `${current.numberOfDetail} detail${current.numberOfDetail === 1 ? '' : 's'}`;

  return (
    <Dialog
      isOpen={open}
      onClose={onClose}
      variant="sheet-bottom"
      className="max-h-[92dvh]"
      ariaLabelledBy="amend-claim-title"
      blockBackdropClose={submitting}
      footer={
        <div className="flex gap-3">
          <Button type="button" variant="command" size="lg" className="flex-1" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[2]"
            disabled={!canSave}
            loading={submitting}
            onClick={() => void onSubmit({ numberOfDetail: nextCount, changeReason: trimmedReason })}
          >
            {submitting ? 'Saving…' : 'Save amendment'}
          </Button>
        </div>
      }
    >
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
          Filed visit
        </p>
        <h2 id="amend-claim-title" className="mt-1 text-2xl font-semibold tracking-tight">
          Amend claim
        </h2>
        <p className="mt-2 text-sm text-neutral-300">
          Filed as {filedLabel}. The change is recorded with your reason for the approver.
        </p>
      </div>

      <div className="flex flex-col gap-5 px-5 py-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="amend-count" className="label-th">No. of Detail ($2)</label>
          <select
            id="amend-count"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            disabled={submitting}
            className={cn(
              'h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
              'appearance-none transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
            )}
          >
            {NUM_DETAIL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          {!changed && (
            <p className="text-mobile-label text-neutral-500">Pick a different count from the {filedLabel} filed.</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="amend-reason" className="label-th">Reason for change</label>
          <textarea
            id="amend-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={AMEND_REASON_MAX}
            rows={3}
            disabled={submitting}
            placeholder="e.g. customer added a second car on site"
            className={cn(
              'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900',
              'placeholder:text-neutral-400 transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
            )}
          />
          <p
            className={cn('text-right text-mobile-label', reasonOk ? 'text-neutral-500' : 'text-[var(--color-warning)]')}
            aria-live="polite"
          >
            {reasonCounter(trimmedReason.length)}
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--color-gb-alert)]"
          >
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

interface AmendClaimPromptProps {
  amend: ReturnType<typeof useAmendClaim>;
}

/** "Filed as N details — Amend claim" row under Claim / Allowance on a
 *  completed visit, plus the sheet it opens (mounted only while open so each
 *  opening starts from the filed figures). Renders nothing when the hook
 *  exposes no amendable report. */
export function AmendClaimPrompt({ amend }: AmendClaimPromptProps) {
  const report = amend.report;
  if (!report) return null;
  const filed = `${report.numberOfDetail} detail${report.numberOfDetail === 1 ? '' : 's'}`;
  return (
    <>
      <div className="-mt-2 mb-6 flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3">
        <p className="text-xs text-neutral-600">Filed as {filed}. Wrong count? Amend it with a reason.</p>
        <Button type="button" variant="command" size="sm" onClick={amend.openSheet}>
          Amend claim
        </Button>
      </div>
      {amend.open && (
        <AmendClaimSheet
          open
          current={{ numberOfDetail: report.numberOfDetail }}
          onClose={amend.close}
          onSubmit={amend.submit}
          submitting={amend.submitting}
          error={amend.error}
        />
      )}
    </>
  );
}
