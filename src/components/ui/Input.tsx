'use client';

import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'h-10 w-full rounded-xl border bg-white px-3 text-sm text-charcoal placeholder:text-neutral-300',
        'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal',
        invalid ? 'border-red-300 focus:border-red-500' : 'border-neutral-200 focus:border-charcoal',
        className,
      )}
      {...rest}
    />
  );
});

export default Input;
