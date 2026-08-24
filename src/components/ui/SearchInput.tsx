import React from 'react';
import { cn } from '@/lib/utils';

type ControlSize = 'sm' | 'md';

interface SearchInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  inputSize?: ControlSize;
  className?: string;
}

// Left padding clears the magnifier; heights match Input's sm/md scale.
const sizeClasses: Record<ControlSize, string> = {
  sm: 'h-8 pl-8 pr-3 text-xs',
  md: 'h-9 pl-9 pr-3 text-sm',
};

/**
 * Table-toolbar search field — the shared Input plus a magnifier glyph, so
 * every list page's free-text filter reads the same at a glance.
 */
export default function SearchInput({ inputSize = 'sm', className, type = 'text', ...rest }: SearchInputProps) {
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
          'w-full rounded-lg border border-neutral-200 bg-white text-neutral-900',
          'placeholder:text-neutral-400 transition-all duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
          sizeClasses[inputSize],
        )}
        {...rest}
      />
    </span>
  );
}
