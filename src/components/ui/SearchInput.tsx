import React from 'react';
import { cn } from '@/lib/utils';

type ControlSize = 'sm' | 'md';

interface SearchInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  inputSize?: ControlSize;
  className?: string;
  /**
   * Shows a × button while the field has text and makes Escape clear it.
   * Pass the handler that empties the query (e.g. `search.clear`).
   */
  onClear?: () => void;
}

// Left padding clears the magnifier, right padding the × button; heights
// match Input's sm/md scale (text stays at 12px or larger).
const sizeClasses: Record<ControlSize, string> = {
  sm: 'h-8 pl-8 pr-3 text-xs',
  md: 'h-10 pl-9 pr-3 text-sm',
};

function ClearButton({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label="Clear search"
      className="interactive absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

/**
 * Table-toolbar search field — the shared Input plus a magnifier glyph, so
 * every list page's free-text filter reads the same at a glance.
 *
 * Live search: pair with `useSearchQuery()` (debounced, plate-normalised
 * query; the typed text stays visible) and `onClear` for the × button. When
 * nothing matches, render `SearchNoMatches`. Never auto-open a record because
 * the search narrowed to one row — the user picks it.
 */
export default function SearchInput({ inputSize = 'sm', className, type = 'text', onClear, onKeyDown, ...rest }: SearchInputProps) {
  const hasText = rest.value != null && String(rest.value) !== '';
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.key === 'Escape' && onClear && hasText) {
      event.preventDefault();
      onClear();
    }
  };
  return (
    <span className={cn('relative block', className)}>
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
      </svg>
      <input
        type={type}
        className={cn(
          'w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised text-ink',
          'placeholder:text-neutral-400 transition-all duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1',
          sizeClasses[inputSize],
          onClear && (inputSize === 'sm' ? 'pr-8' : 'pr-9'),
        )}
        onKeyDown={handleKeyDown}
        {...rest}
      />
      {onClear && hasText && <ClearButton onClear={onClear} />}
    </span>
  );
}
