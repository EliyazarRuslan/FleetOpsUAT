import { fmtSgTime } from '@/lib/sgTime';
import type { DraftStatus } from './useQuoteDraft';
import styles from '../../../../_components/vendorShell.module.css';

/** Autosave pill: Saving… / Saved 10:42 (SGT) / Couldn't save — retrying. */
export default function SaveStatus({ status }: { status: DraftStatus }) {
  let text: string | null = null;
  let tone = 'border-warm-border text-neutral-600';
  if (status.kind === 'saving') text = 'Saving…';
  if (status.kind === 'saved') text = `Saved ${fmtSgTime(status.at)}`;
  if (status.kind === 'error') {
    text = "Couldn't save — retrying";
    tone = 'border-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]';
  }
  return (
    <p role="status" aria-live="polite" className="min-h-8 text-right">
      {text && (
        <span className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 font-mono text-mobile-label tabular-nums ${tone}`}>
          {status.kind === 'saving' && <span aria-hidden className={`${styles.spinner} size-3`} />}
          {status.kind === 'saved' && <span aria-hidden className="size-1.5 rounded-full bg-success" />}
          {text}
        </span>
      )}
    </p>
  );
}

/** Stop-the-line banner when the quote moved on elsewhere (409). */
export function ConflictBanner({ message, onReload }: { message: string; onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border-l-4 border-danger bg-[var(--status-danger-bg)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="text-[var(--status-danger-fg)]">
        <p className="text-mobile-support font-semibold">This quote changed elsewhere — reload</p>
        <p className="text-mobile-label">{message}. Autosave has stopped; what you typed is still on this screen.</p>
      </div>
      <button
        type="button"
        onClick={onReload}
        className="h-11 shrink-0 rounded-md bg-charcoal px-4 text-mobile-support font-semibold text-cream transition-colors hover:bg-charcoal-light active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        Reload
      </button>
    </div>
  );
}
