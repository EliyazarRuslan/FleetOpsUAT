'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type MobileButtonVariant = 'primary' | 'secondary';
/** `md`: 48px, 16px label. `chip`: at least 48px (44px on short screens), wraps a 14px label (secondary actions in a row). */
type MobileButtonSize = 'md' | 'chip';

interface MobileButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: MobileButtonVariant;
  size?: MobileButtonSize;
  loading?: boolean;
  type?: 'button' | 'submit';
  children: ReactNode;
}

const VARIANT_CLASS: Record<MobileButtonVariant, string> = {
  primary: cn(
    'border border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]',
    'hover:border-[var(--color-primary-dark)] hover:bg-[var(--color-primary-dark)] active:bg-[var(--color-primary-dark)]',
    'disabled:border-[var(--color-neutral-200)] disabled:bg-[var(--color-neutral-200)] disabled:text-neutral-500',
  ),
  secondary: cn(
    'border border-[var(--mobile-control-border)] bg-[var(--color-surface-raised)] text-charcoal',
    'hover:bg-[var(--color-muted-bg)] active:bg-[var(--color-neutral-100)]',
    'disabled:text-neutral-400',
  ),
};

const SIZE_CLASS: Record<MobileButtonSize, string> = {
  md: 'h-12 px-4 text-mobile-body',
  chip: 'min-h-12 whitespace-normal px-2 py-2 text-mobile-support leading-tight [@media(max-height:700px)]:min-h-11',
};

/**
 * Phone v2 action button: flat (no gradient), 48px tall, 6px radius, 16px
 * semibold label. Loading keeps the label's width and sets aria-busy.
 */
export default function MobileButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: MobileButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'interactive relative inline-flex items-center justify-center rounded-mobile-control font-semibold disabled:cursor-not-allowed',
        SIZE_CLASS[size],
        VARIANT_CLASS[variant],
        className,
      )}
      {...rest}
    >
      {loading && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
        </span>
      )}
      {/* opacity, not visibility: the label stays the button's accessible name while loading. */}
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>{children}</span>
    </button>
  );
}
