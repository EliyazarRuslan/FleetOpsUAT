import { cn } from '@/lib/utils';
import type { SelectOption } from './constants';

interface JobTypeRowsProps {
  purposeOfDetail: string[];
  /** Rows render read-only — job completed OR not started yet. */
  locked: boolean;
  canAdd: boolean;
  optionsFor: (index: number) => SelectOption[];
  onChangeAt: (index: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (index: number) => void;
}

export default function JobTypeRows({
  purposeOfDetail,
  locked,
  canAdd,
  optionsFor,
  onChangeAt,
  onAddRow,
  onRemoveRow,
}: JobTypeRowsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="purposeOfDetail-0" className="label-th">Job Type</label>
      {/* Filled values are unique across rows (optionsFor excludes other rows' picks)
          and at most one empty row can exist (add is gated on all rows being filled),
          so the value itself is a stable key. */}
      {purposeOfDetail.map((value, index) => (
        <div key={value === '' ? '__empty__' : value} className="flex items-center gap-2">
          <select
            id={`purposeOfDetail-${index}`}
            aria-label={index === 0 ? undefined : `Job type ${index + 1}`}
            value={value}
            onChange={(e) => onChangeAt(index, e.target.value)}
            disabled={locked}
            className={cn(
              'h-11 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
              'appearance-none transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              locked && 'bg-neutral-50 text-neutral-600',
            )}
          >
            <option value="">Select job type…</option>
            {optionsFor(index).map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          {index > 0 && !locked && (
            <button
              type="button"
              onClick={() => onRemoveRow(index)}
              aria-label={`Remove job type ${index + 1}`}
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-200',
                'text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-600',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              )}
            >
              <svg
                className="size-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M20 12H4" />
              </svg>
            </button>
          )}
        </div>
      ))}
      {canAdd && !locked && (
        <button
          type="button"
          onClick={onAddRow}
          className={cn(
            'flex items-center gap-1.5 self-start py-1 text-sm font-medium',
            'text-[var(--color-primary-accessible)] transition-colors hover:text-[var(--color-primary-accessible-hover)]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 rounded',
          )}
        >
          <svg
            className="size-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Add job type
        </button>
      )}
    </div>
  );
}
