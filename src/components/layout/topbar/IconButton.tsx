'use client';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/lib/utils';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  active?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** 36px square top-bar trigger. `label` is both the accessible name and tooltip. */
export function IconButton({ label, active = false, className = '', children, ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      data-active={active ? 'true' : undefined}
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-warm-border bg-surface-raised text-charcoal transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] data-[active=true]:border-[var(--color-primary)] data-[active=true]:bg-[var(--color-primary-50)] data-[active=true]:text-[var(--color-primary-accessible)]',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
