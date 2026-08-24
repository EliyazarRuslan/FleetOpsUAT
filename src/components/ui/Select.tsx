import React from 'react';
import { cn } from '@/lib/utils';

type ControlSize = 'sm' | 'md' | 'lg' | 'compact';

interface SelectOption {
  label: string;
  value: string;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children' | 'size'> {
  label?: string;
  options: SelectOption[];
  error?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
  selectSize?: ControlSize;
}

// Unified height scale — matches Button/Input/Textarea.
const sizeClasses: Record<ControlSize, string> = {
  compact: 'h-7 px-2.5 text-xs',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-3 text-sm',
  lg: 'h-10 px-3.5 text-sm',
};

export default function Select({
  label,
  options,
  error,
  placeholder,
  required,
  className,
  id,
  selectSize = 'md',
  ...rest
}: SelectProps) {
  const selectId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={selectId} className="label-th">
          {label}
          {required && <span className="ml-1 text-[var(--color-danger)]">*</span>}
        </label>
      )}
      <select
        id={selectId}
        required={required}
        className={cn(
          'w-full rounded-lg border border-neutral-200 bg-white text-neutral-900',
          'transition-colors appearance-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
          sizeClasses[selectSize],
          error ? 'border-[color-mix(in_srgb,var(--color-danger)_55%,white)]' : '',
        )}
        {...rest}
      >
        {placeholder && (
          <option value="" disabled>{placeholder}</option>
        )}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      {error && <p className="text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
