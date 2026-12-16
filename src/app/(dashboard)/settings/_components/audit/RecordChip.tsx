'use client';

import Link from 'next/link';
import { useState } from 'react';
import { shortRecordId } from './auditLabels';

interface RecordChipProps {
  recordId: string | null;
  table?: string | null;
  /** Plate / reference resolved by the server — shown instead of the raw id. */
  label?: string | null;
  /** Where the record opens; renders the label as a link. */
  href?: string | null;
}

/** The record's readable label, linked when it has a page. The raw id stays copyable beside it. */
export default function RecordChip({ recordId, table, label, href }: RecordChipProps) {
  if (!recordId) return <span className="text-xs text-neutral-500">no record</span>;
  const text = label ?? shortRecordId(recordId);
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      {href ? (
        <Link
          href={href}
          title={`Open ${text}`}
          className="interactive truncate rounded-md px-1 text-xs font-medium text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
        >
          {text}
        </Link>
      ) : label ? (
        <span className="truncate text-xs font-medium text-ink" title={recordId}>{label}</span>
      ) : null}
      <CopyIdButton recordId={recordId} table={table} showId={!label && !href} />
    </span>
  );
}

/**
 * The record id as a copyable monospace chip. Audit record ids are cuids — too
 * long to read and too important to hide, so the chip shows a stub and hands
 * over the full value on click.
 */
function CopyIdButton({ recordId, table, showId }: { recordId: string; table?: string | null; showId: boolean }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recordId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      console.error('[audit] clipboard copy failed', err);
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      title={table ? `${table} · ${recordId}` : recordId}
      aria-label={`Copy record id ${recordId}`}
      className="interactive touch-hit group inline-flex max-w-full items-center gap-1.5 rounded-md border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2 py-1 hover:border-[var(--color-primary)] hover:bg-surface-raised"
    >
      {showId && (
        <span className="truncate font-mono text-2xs text-neutral-500 group-hover:text-ink">
          {shortRecordId(recordId)}
        </span>
      )}
      {copied ? (
        <svg aria-hidden className="size-3 shrink-0 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
        </svg>
      ) : (
        <svg aria-hidden className="size-3 shrink-0 text-neutral-500 group-hover:text-[var(--color-primary-dark)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25c0-.621.504-1.125 1.125-1.125h.375a3.75 3.75 0 013.75 3.75v1.875c0 .621.504 1.125 1.125 1.125H16.5a3.75 3.75 0 013.75 3.75v.125" />
        </svg>
      )}
      <span className="sr-only" aria-live="polite">{copied ? 'Record id copied' : ''}</span>
    </button>
  );
}
