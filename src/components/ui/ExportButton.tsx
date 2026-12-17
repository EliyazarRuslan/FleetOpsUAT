'use client';

import { fmtInt } from '@/lib/format/number';
import { DISABLED_CONTROL, FOCUS_RING, FOCUS_RING_INSET } from './controlStates';
import { useState, useEffect, useRef } from 'react';
import { exportHref, exportScopeText, type ExportButtonItem } from './exportScope';

export type { ExportButtonItem } from './exportScope';

export interface ExportButtonProps {
  items: ExportButtonItem[];
  /** Menu trigger text (several reports only). */
  label?: string;
  /** Greys out the trigger — used when the role lacks the module's `export` action. */
  disabled?: boolean;
  /** Tooltip for the trigger, e.g. the reason it is disabled. */
  title?: string;
  /**
   * Rows the export would contain, when the page knows it. `0` disables the
   * button ("Nothing to export"); omit while loading or when unknown.
   */
  rowCount?: number;
  /** Only pass these when the export contains exactly the loaded rows. */
  loadedCount?: number;
  totalCount?: number;
  /** 'md' (default) = 40px (44px on touch widths); 'sm' = 32px, to sit beside 32px filters. */
  size?: 'sm' | 'md';
}

const TRIGGER_BASE =
  `dashboard-touch interactive group inline-flex cursor-pointer items-center gap-2 rounded-md border border-[var(--color-control-border)] bg-surface-raised font-medium text-ink ${DISABLED_CONTROL} ${FOCUS_RING}`;
const TRIGGER_SIZE = {
  md: 'min-h-11 sm:min-h-10 px-4 py-2 text-sm',
  sm: 'h-8 px-3 text-xs',
} as const;
const triggerClass = (size: ExportButtonProps['size'] = 'md') => `${TRIGGER_BASE} ${TRIGGER_SIZE[size]}`;

function DownloadIcon() {
  return (
    <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
    </svg>
  );
}

function SingleExportContent({ item, partialLabel }: { item: ExportButtonItem; partialLabel?: string }) {
  return (
    <>
      <DownloadIcon />
      <span>{partialLabel ?? 'Export (.xlsx)'}</span>
      <span className="text-xs font-normal text-neutral-500 group-disabled:text-disabled-fg">· {exportScopeText(item)}</span>
    </>
  );
}

/**
 * One report: a single "Export (.xlsx)" download that states its scope
 * ("All workshop jobs" / "Current filters"). Disabled with a reason when the
 * role can't export or there are no rows.
 */
function SingleExport({ item, disabled, title, rowCount, size, partialLabel }: Omit<ExportButtonProps, 'items'> & { item: ExportButtonItem; partialLabel?: string }) {
  const empty = rowCount === 0;
  const accessibleLabel = partialLabel
    ? { 'aria-label': partialLabel, 'aria-description': exportScopeText(item) }
    : {};
  if (disabled || empty) {
    return (
      <button type="button" {...accessibleLabel} disabled title={title ?? (empty ? 'Nothing to export' : undefined)} className={triggerClass(size)}>
        <SingleExportContent item={item} partialLabel={partialLabel} />
      </button>
    );
  }
  return (
    <a href={exportHref(item)} {...accessibleLabel} download title={title} className={triggerClass(size)}>
      <SingleExportContent item={item} partialLabel={partialLabel} />
    </a>
  );
}

/**
 * Excel export for a list page. With one item it is a single download button
 * (no menu); with several it is a menu of reports. Always pass `rowCount` when
 * the page knows how many rows it shows, so an empty list can't be exported.
 */
export default function ExportButton(props: ExportButtonProps) {
  const { items, loadedCount, totalCount, ...rest } = props;
  const partialLabel = loadedCount !== undefined && totalCount !== undefined && totalCount > loadedCount
    ? `Export loaded ${fmtInt(loadedCount)} of ${fmtInt(totalCount)}`
    : undefined;
  if (items.length === 1) return <SingleExport {...rest} item={items[0]} partialLabel={partialLabel} />;
  return <ExportMenu {...props} label={partialLabel ?? props.label} />;
}

// Several reports: a button that toggles a list of download links to
// `/api/export/{type}`. Closes on outside-click and Escape, restoring focus
// to the trigger.
function ExportMenu({ items, label = 'Export (.xlsx)', disabled = false, title, rowCount, size }: ExportButtonProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button ref={triggerRef} type="button" onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        disabled={disabled || rowCount === 0} title={title ?? (rowCount === 0 ? 'Nothing to export' : undefined)}
        className={triggerClass(size)}>
        <DownloadIcon />
        {label}
        <svg className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <ul className="absolute right-0 top-full z-50 mt-1 w-56 rounded-md border border-[var(--color-warm-border)] bg-surface-raised py-1 shadow-raised">
          {items.map((item) => (
            <li key={item.type}>
              <a href={exportHref(item)} download onClick={() => setOpen(false)}
                className={`dashboard-touch flex items-center gap-2 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 transition-colors ${FOCUS_RING_INSET}`}>
                <svg className="size-4 text-decor shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
