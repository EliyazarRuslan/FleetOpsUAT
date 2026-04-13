'use client';

import { cn } from '@/lib/utils';

interface FormContainerProps {
  title: string;
  description?: string;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
  error?: string | null;
  submitLabel: string;
  submitPending?: boolean;
  onCancel?: () => void;
  cancelLabel?: string;
  submitVariant?: 'primary' | 'danger';
  className?: string;
}

/** Responsive form shell — single column mobile, field grid desktop, sticky footer */
export default function FormContainer({
  title,
  description,
  onSubmit,
  children,
  error,
  submitLabel,
  submitPending,
  onCancel,
  cancelLabel = 'Cancel',
  submitVariant = 'primary',
  className,
}: FormContainerProps) {
  const submitBg = submitVariant === 'danger'
    ? 'bg-red-600 hover:bg-red-700'
    : 'bg-charcoal hover:bg-neutral-800';

  return (
    <div className={cn('card p-4 sm:p-5', className)}>
      <div>
        <h3 className="text-sm font-semibold text-charcoal">{title}</h3>
        {description && <p className="mt-1 text-xs text-neutral-500">{description}</p>}
      </div>

      <form onSubmit={onSubmit} className="mt-4 space-y-4">
        {children}

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="submit"
            disabled={submitPending}
            className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${submitBg}`}
          >
            {submitPending ? 'Working…' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

interface FormRowProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function FormRow({ label, htmlFor, required, children, className }: FormRowProps) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function FormGrid({ children, cols = 2 }: { children: React.ReactNode; cols?: 1 | 2 | 3 }) {
  const gridClass = cols === 3
    ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3'
    : cols === 2
    ? 'grid gap-3 sm:grid-cols-2'
    : 'space-y-3';
  return <div className={gridClass}>{children}</div>;
}
