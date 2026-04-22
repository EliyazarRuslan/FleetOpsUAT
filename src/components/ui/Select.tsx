import React from 'react';
import { cn } from '@/lib/utils';

interface SelectOption {
  label: string;
  value: string;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  options: SelectOption[];
  error?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
}

export default function Select({
  label,
  options,
  error,
  placeholder,
  required,
  className,
  id,
  ...rest
}: SelectProps) {
  const selectId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={selectId} className="label-th">
          {label}
          {required && <span className="ml-1 text-red-500">*</span>}
        </label>
      )}
      <select
        id={selectId}
        required={required}
        className={cn(
          'w-full rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 min-h-[44px]',
          'transition-colors appearance-none',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal',
          error ? 'border-red-400' : '',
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
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
