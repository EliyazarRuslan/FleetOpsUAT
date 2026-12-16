'use client';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/lib/utils';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  active?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** 44px square phone trigger, 36px from sm. `label` is both the accessible name and tooltip. */
export function IconButton({ label, active = false, className = '', children, ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      data-active={active ? 'true' : undefined}
      className={cn(
        'inline-flex size-11 shrink-0 sm:size-9 items-center justify-center rounded-md border border-header-border bg-header text-header-fg transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] hover:text-ink data-[active=true]:border-[var(--color-primary)] data-[active=true]:bg-[var(--color-primary-50)] data-[active=true]:text-[var(--color-primary-accessible)]',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
