import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatSgd } from '@/lib/mobile/format';

export interface CategoryOption<T extends string> {
  value: T;
  label: string;
}

/** One numbered step card of the claim form. */
export function ClaimStep({ id, step, title, hint, children }: { id: string; step: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card flex flex-col gap-3 px-4 py-4">
      <div>
        <h2 id={id} className="m-0 text-mobile-body font-semibold text-charcoal">
          <span className="text-neutral-500">{step}. </span>
          {title}
        </h2>
        {hint && <p className="text-mobile-support text-neutral-600">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

interface CategoryGridProps<T extends string> {
  options: readonly CategoryOption<T>[];
  value: T | '';
  error?: string;
  onPick: (value: T) => void;
}

/** The simple category grid — four large toggle tiles. */
export function CategoryGrid<T extends string>({ options, value, error, onPick }: CategoryGridProps<T>) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="sr-only">Claim category</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(opt.value)}
              className={cn(
                'interactive flex min-h-14 items-center justify-center rounded-lg border px-4 text-mobile-body font-semibold transition-colors motion-reduce:transition-none',
                active
                  ? 'border-charcoal bg-[var(--color-primary-50)] text-charcoal ring-2 ring-[var(--color-primary)]'
                  : 'border-[var(--color-warm-border)] bg-white text-neutral-700 hover:border-[var(--color-primary)]',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {error && <p className="mt-2 text-mobile-support font-medium text-[var(--color-danger)]">{error}</p>}
    </fieldset>
  );
}

/**
 * What will be sent, in words, right above Submit — so the amount and the
 * receipt count are checked once more before the claim leaves the phone.
 */
export function ClaimReview({ category, amount, photos }: { category: string | null; amount: number | null; photos: number }) {
  if (!category && amount == null) return null;
  return (
    <section aria-label="Check before you submit" className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3">
      <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Check before you submit</p>
      <p className="mt-1 text-mobile-body text-charcoal">
        {category ?? 'Pick a category'} claim ·{' '}
        <span className="text-xl font-semibold tabular-nums">{amount == null ? 'Enter an amount' : formatSgd(amount)}</span>
      </p>
      <p className="text-mobile-support text-neutral-600">
        {photos === 0 ? 'No receipt photo attached.' : `${photos} ${photos === 1 ? 'photo' : 'photos'} attached.`}
      </p>
    </section>
  );
}
