import { cn } from '@/lib/utils';

/** Plate / vehicle number: never wraps, never truncates, tabular digits. */
export function PlateCell({ plate, className }: { plate: string | null | undefined; className?: string }) {
  return <span className={cn('whitespace-nowrap font-medium tabular-nums text-charcoal', className)}>{plate || '—'}</span>;
}

/** Job refs and IDs: body font, tabular digits, one line. */
export function RefCell({ value, className }: { value: string | number | null | undefined; className?: string }) {
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{value ?? '—'}</span>;
}

/**
 * Long text (company, workshop, model, remarks): one line with ellipsis; the
 * full text is in the native tooltip.
 */
export function TruncCell({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return <span className="text-neutral-400">—</span>;
  return (
    <span className={cn('block max-w-[16rem] truncate', className)} title={text}>
      {text}
    </span>
  );
}

/** Light group row inside a table body: thin dividers, no dark bar. */
export function TableGroupRow({ colSpan, label, count, children }: { colSpan: number; label: string; count?: number; children?: React.ReactNode }) {
  return (
    <tr>
      <th
        scope="colgroup"
        colSpan={colSpan}
        className="border-y border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-1.5 text-left text-xs font-semibold text-neutral-600"
      >
        <span className="inline-flex items-center gap-2">
          {label}
          {count != null && <span className="font-normal tabular-nums text-neutral-500">{count.toLocaleString('en-SG')}</span>}
          {children}
        </span>
      </th>
    </tr>
  );
}
