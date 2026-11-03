'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';

interface RecoveryCreatedPanelProps {
  /** Human-facing job reference — falls back to the raw job id when absent.
   *  When `queued` is true, the vehicle plate stands in for a reference that
   *  hasn't been minted yet. */
  reference: string;
  /**
   * False when the job row was written but the Recovery case failed to
   * replicate, so the job won't show up in the Recovery list yet. Ignored
   * when `queued` is true.
   */
  replicated: boolean;
  onView: () => void;
  /**
   * True when the job was saved to the offline queue instead of created
   * immediately (no connection, or the link was dead) — no server reference
   * exists yet.
   */
  queued?: boolean;
}

/**
 * Confirmation shown after POST /api/mobile/recoveries succeeds, or after
 * the job is queued for offline sync.
 *
 * The reference is the one thing the SRT reads back over the radio, so it gets
 * the display treatment: large, monospace, letter-spaced and selectable.
 */
export default function RecoveryCreatedPanel({
  reference,
  replicated,
  onView,
  queued = false,
}: RecoveryCreatedPanelProps) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-center px-4 py-10">
      <div
        aria-hidden
        className="flex size-14 items-center justify-center rounded-full bg-[var(--color-primary-50)]"
      >
        <svg
          className="size-7 text-[var(--color-primary-dark)]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </div>

      <p className="mt-5 text-mobile-label font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
        {queued ? 'Recovery job saved' : 'Recovery job created'}
      </p>

      <p className="mt-2 select-all break-all text-center font-mono text-2xl font-semibold tracking-tight text-[var(--color-charcoal)]">
        {reference}
      </p>

      {queued ? (
        <p
          role="status"
          className="mt-5 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          Saved on this phone — the job is created when you are back online. Track it under{' '}
          <Link href="/m/sync" className="font-medium underline">
            Sync
          </Link>
          .
        </p>
      ) : (
        !replicated && (
          <p
            role="status"
            className="mt-5 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            Job created but case sync failed — it may not appear in Recovery yet.
          </p>
        )
      )}

      <Button size="lg" className="mt-6 w-full font-semibold" onClick={onView}>
        {queued ? 'Back to Recoveries' : 'View in Recovery'}
      </Button>
    </div>
  );
}
