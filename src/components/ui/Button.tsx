'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import Spinner from './spinner';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost' | 'outline' | 'danger' | 'link';
type Size = 'sm' | 'md' | 'lg' | 'compact';

interface ButtonProps {
  variant?: Variant;
  size?: Size;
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

// Unified height system across interactive controls.
// compact: 28px (inline table cells only)
// sm: 32px, md: 36px (default), lg: 40px
const sizeClasses: Record<Size, string> = {
  compact: 'h-7 px-2.5 text-xs',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-sm',
  lg: 'h-10 px-5 text-sm',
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
        'inline-flex items-center gap-2 rounded-lg font-medium transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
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
