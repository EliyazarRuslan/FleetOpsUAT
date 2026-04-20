'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import Spinner from './spinner';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost' | 'outline' | 'danger' | 'link';

interface ButtonProps {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg' | 'compact';
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  type?: 'button' | 'submit';
  onClick?: () => void;
}

const variantClasses: Record<Variant, string> = {
  primary: 'bg-charcoal text-white hover:bg-charcoal-light active:bg-charcoal-dark shadow-sm',
  secondary: 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200/80',
  destructive: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  ghost: 'bg-transparent text-neutral-600 hover:bg-neutral-100',
  outline: 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 hover:border-neutral-300',
  link: 'text-charcoal underline-offset-2 hover:underline px-0 py-0',
};

const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
  compact: 'h-8 px-3 text-xs',
  sm: 'px-3 py-1.5 text-[12px] min-h-[44px] sm:min-h-0',
  md: 'px-4 py-2 text-[13px] min-h-[44px] sm:min-h-0',
  lg: 'px-6 py-2.5 text-[13px] min-h-[44px] sm:min-h-0',
};

export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  children,
  className,
  type = 'button',
  onClick,
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={isDisabled}
      className={cn(
        'inline-flex items-center gap-2 rounded-xl font-medium transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2',
        variant !== 'link' && sizeClasses[size],
        variantClasses[variant],
        isDisabled && 'opacity-50 cursor-not-allowed pointer-events-none',
        className,
      )}
    >
      {loading ? (
        <Spinner size="sm" />
      ) : icon ? (
        <span className="shrink-0">{icon}</span>
      ) : null}
      {children}
    </button>
  );
}

export type { Variant };
