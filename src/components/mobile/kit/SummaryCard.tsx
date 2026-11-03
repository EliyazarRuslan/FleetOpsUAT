import { useId, type ReactNode } from 'react';

export interface SummaryFact {
  label: string;
  value: ReactNode;
}

interface SummaryCardProps {
  title: string;
  facts: readonly SummaryFact[];
  /** Pass only when the caller's permissions allow editing these facts. */
  onEdit?: () => void;
  editLabel?: string;
}

function isBlank(v: ReactNode): boolean {
  return v == null || v === false || (typeof v === 'string' && v.trim() === '');
}

/**
 * Read-only known facts (vehicle, customer, schedule) as a compact card.
 * Missing values stay visible as "Not provided" so gaps are never hidden.
 * An explicit Edit button appears only when the caller grants it.
 */
export default function SummaryCard({ title, facts, onEdit, editLabel = 'Edit' }: SummaryCardProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="card px-4 py-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h3 id={headingId} className="m-0 text-mobile-body font-semibold text-charcoal">
          {title}
        </h3>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            aria-label={`${editLabel} ${title}`}
            className="interactive -mr-2 min-h-12 rounded-sm px-3 text-mobile-support font-semibold text-[var(--color-primary-accessible)]"
          >
            {editLabel}
          </button>
        )}
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {facts.map((f) => (
          <div key={f.label} className="contents">
            <dt className="pt-0.5 text-mobile-label font-semibold text-neutral-500">{f.label}</dt>
            <dd className="m-0 break-words text-mobile-body text-charcoal">
              {isBlank(f.value) ? <span className="text-neutral-500 italic">Not provided</span> : f.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
