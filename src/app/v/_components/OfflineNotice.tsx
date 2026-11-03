'use client';

interface OfflineNoticeProps {
  offline: boolean;
  pending: boolean;
  onRetry: () => void;
}

/** Network failure on a mutation: nothing was lost, retry sends the same request again. */
export default function OfflineNotice({ offline, pending, onRetry }: OfflineNoticeProps) {
  if (!offline) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border-l-4 border-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] px-4 py-3">
      <p className="text-mobile-support text-[var(--status-warning-fg)]">
        <strong className="font-semibold">No connection</strong> — your changes are kept.
      </p>
      <button
        type="button"
        onClick={onRetry}
        disabled={pending}
        className="h-10 rounded-md bg-charcoal px-4 text-mobile-support font-semibold text-cream transition-colors hover:bg-charcoal-light active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal disabled:opacity-50"
      >
        {pending ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  );
}
