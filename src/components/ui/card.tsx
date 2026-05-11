import React from 'react';
import { cn } from '@/lib/utils';

export type CardVariant = 'default' | 'flat';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

interface CardProps {
  variant?: CardVariant;
  // Optional header fields — retained for backward compatibility.
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  // Padding applied to the body region. Defaults to `p-4` when omitted.
  padding?: CardPadding;
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}

const paddingClasses: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-5',
  lg: 'p-6',
};

export default function Card({
  variant = 'default',
  title,
  description,
  actions,
  padding,
  children,
  className,
  onClick,
}: CardProps) {
  const hasHeader = Boolean(title || description || actions);
  const bodyPaddingClass = padding
    ? paddingClasses[padding]
    : hasHeader
    ? paddingClasses.md
    : 'p-4';

  const interactive = typeof onClick === 'function';
  const baseClass = variant === 'flat' ? 'card-flat' : 'card';

  const interactiveProps = interactive
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick,
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onClick?.();
          }
        },
      }
    : {};

  return (
    <div
      className={cn(
        baseClass,
        interactive && 'cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--color-charcoal)] focus-visible:outline-offset-2',
        className,
      )}
      {...interactiveProps}
    >
      {hasHeader && (
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-neutral-100">
          <div className="min-w-0">
            {title && (
              <h3 className="font-semibold text-neutral-900 text-sm">{title}</h3>
            )}
            {description && (
              <p className="text-xs text-neutral-400 mt-0.5">{description}</p>
            )}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}
      <div className={bodyPaddingClass}>{children}</div>
    </div>
  );
}
