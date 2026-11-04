'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import Spinner from './spinner';
import { CspButton } from '@/components/security/Csp';


/**
 * GBCR CRM Industrial-Luxury Button.
 *
 * Variants:
 *   primary   -> gold gradient CTA (Save, Create, Confirm)
 *   command   -> warm outlined secondary (toolbar / utility actions)
 *   danger    -> destructive actions (Delete, Deactivate)
 *   warning   -> caution actions (Archive, Pause)
 *   ghost     -> text-only, inherits command tokens minus background
 *   link      -> inline underline link style
 *
 * Legacy aliases preserved so existing callers keep working:
 *   accent      -> primary
 *   outline     -> command
 *   secondary   -> command
 *   destructive -> danger
 *
 * Spec source: DESIGN.md §3 (Button tokens table).
 */

type CanonicalVariant = 'primary' | 'command' | 'danger' | 'warning' | 'ghost' | 'link';
type LegacyVariant = 'accent' | 'outline' | 'secondary' | 'destructive';
type Variant = CanonicalVariant | LegacyVariant;

type Size = 'compact' | 'sm' | 'md' | 'lg';

interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  emphasize?: boolean;
  children?: React.ReactNode;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  ref?: React.Ref<HTMLButtonElement>;
}

// Map legacy variants onto the canonical set. Keeping this as a pure lookup
// means callers don't break while the design system consolidates.
const aliasMap: Record<Variant, CanonicalVariant> = {
  primary: 'primary',
  accent: 'primary',
  command: 'command',
  outline: 'command',
  secondary: 'command',
  danger: 'danger',
  destructive: 'danger',
  warning: 'warning',
  ghost: 'ghost',
  link: 'link',
};

// Tokens pulled verbatim from DESIGN.md §3. Disabled states intentionally
// share a neutral stone palette across non-primary variants.
const variantClasses: Record<CanonicalVariant, string> = {
  primary: cn(
    // rest
    'border border-[var(--color-primary)] text-[var(--color-on-primary)] shadow-sm',
    // hover (inline style handles the base gradient; hover swaps the gradient)
    'hover:shadow-md hover:[background:linear-gradient(180deg,var(--color-primary-lighter)_0%,var(--color-primary-light)_100%)]',
    // active
    'active:bg-[var(--color-primary-dark)] active:[background:var(--color-primary-dark)] active:shadow-[inset_0_1px_2px_rgba(0,0,0,0.15)]',
    // disabled
    'disabled:bg-neutral-200 disabled:[background:var(--color-neutral-200)] disabled:border-neutral-300 disabled:text-neutral-400 disabled:shadow-none',
  ),
  command: cn(
    // rest
    'border border-[var(--color-warm-border)] bg-[var(--color-command-bg)] text-[var(--color-command-fg)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
    // hover — warm gold wash
    'hover:border-[var(--color-primary)] hover:bg-[var(--color-command-hover-bg)] hover:text-[var(--color-primary-accessible)] hover:shadow-[0_1px_3px_color-mix(in_srgb,var(--color-primary)_15%,transparent)]',
    // active
    'active:border-[var(--color-primary-dark)] active:bg-[var(--color-command-active-bg)] active:text-[var(--color-command-active-fg)] active:shadow-[inset_0_1px_2px_color-mix(in_srgb,var(--color-primary-dark)_20%,transparent)]',
    // disabled
    'disabled:border-neutral-200 disabled:bg-neutral-100 disabled:text-neutral-400 disabled:shadow-none',
  ),
  // Danger/warning stay deliberately tinted (never solid fills) per
  // DESIGN.md §3. The three-step ramp is derived from the --status-* tokens:
  // backgrounds strengthen from a white-diluted tint to the full status bg to
  // a fg-shifted press state, and borders strengthen toward the status hue.
  danger: cn(
    'border border-[color-mix(in_srgb,var(--color-danger)_22%,var(--color-surface-raised))] bg-[color-mix(in_srgb,var(--status-danger-bg)_40%,var(--color-surface-raised))] text-[var(--status-danger-fg)]',
    'hover:border-[color-mix(in_srgb,var(--color-danger)_42%,var(--color-surface-raised))] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]',
    'active:border-[var(--color-danger)] active:bg-[color-mix(in_srgb,var(--status-danger-bg)_88%,var(--color-danger))] active:text-[var(--status-danger-fg)] active:shadow-[inset_0_1px_2px_color-mix(in_srgb,var(--status-danger-fg)_20%,transparent)]',
    'disabled:border-neutral-200 disabled:bg-neutral-100 disabled:text-neutral-400',
  ),
  // Warning's fg token is amber-800 (a brown), so the amber chroma for the
  // border ramp comes from --color-gb-gold (static brand amber): warning is
  // semantic and must not follow the selected palette accent.
  warning: cn(
    'border border-[color-mix(in_srgb,var(--color-gb-gold)_50%,var(--color-surface-raised))] bg-[color-mix(in_srgb,var(--status-warning-bg)_35%,var(--color-surface-raised))] text-[var(--status-warning-fg)]',
    'hover:border-[color-mix(in_srgb,var(--color-gb-gold)_70%,var(--color-surface-raised))] hover:bg-[var(--status-warning-bg)] hover:text-[var(--status-warning-fg)]',
    'active:border-[var(--color-gb-gold)] active:bg-[color-mix(in_srgb,var(--status-warning-bg)_78%,var(--color-gb-gold))] active:text-[var(--status-warning-fg)] active:shadow-[inset_0_1px_2px_color-mix(in_srgb,var(--status-warning-fg)_20%,transparent)]',
    'disabled:border-neutral-200 disabled:bg-neutral-100 disabled:text-neutral-400',
  ),
  // Ghost is command-styled text without the resting background/border — on
  // hover it adopts the command hover tint so it still feels interactive.
  ghost: cn(
    'border border-transparent bg-transparent text-[var(--color-command-fg)]',
    'hover:bg-[var(--color-primary-50)] hover:text-[var(--color-primary-accessible)]',
    'active:bg-[var(--color-command-active-bg)] active:text-[var(--color-command-active-fg)]',
    'disabled:bg-transparent disabled:text-neutral-400',
  ),
  link: cn(
    'bg-transparent text-ink underline-offset-2',
    'hover:underline hover:text-[var(--color-primary-accessible)]',
    'disabled:text-neutral-400 disabled:no-underline',
  ),
};

// Size tokens. `md` keeps the 44px mobile touch target per DESIGN.md §10,
// narrowing to 40px on sm+ screens where pointer precision is higher.
// `compact` is the only size that can legitimately skip the 44px floor —
// it's scoped to inline table cell actions where rows enforce density.
const sizeClasses: Record<Size, string> = {
  compact: 'h-7 min-h-[28px] px-2.5 text-xs gap-1.5',
  sm: 'h-8 min-h-[32px] px-3 text-xs gap-1.5',
  md: 'min-h-[44px] sm:min-h-[40px] h-11 sm:h-10 px-4 text-sm gap-2',
  lg: 'h-12 min-h-[48px] px-5 text-sm gap-2',
};

// Primary gets its gradient via inline style so the exact token from the
// design spec stays authoritative; hover/active swaps are handled by
// Tailwind arbitrary-property utilities above.
const PRIMARY_GRADIENT =
  'linear-gradient(180deg, var(--color-primary-light) 0%, var(--color-primary) 100%)';

function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  emphasize = false,
  children,
  className,
  type = 'button',
  style,
  ref,
  ...rest
}: ButtonProps) {
  const canonical = aliasMap[variant] ?? 'primary';
  const isDisabled = disabled || loading;

  // Emphasize strengthens the resting ring/border on command (or ghost, which
  // is a command derivative). It must NOT flip ghost back into a fill —
  // that's explicitly banned by DESIGN.md §3.
  const emphasizeClass =
    emphasize && (canonical === 'command' || canonical === 'ghost')
      ? 'ring-1 ring-[var(--color-warm-border)] ring-offset-0 border-[color:var(--color-primary)]'
      : '';

  // Only the primary variant carries the inline gradient. When disabled we
  // drop the gradient so the neutral stone disabled tokens can take over.
  const primaryStyle: React.CSSProperties | undefined =
    canonical === 'primary' && !isDisabled ? { background: PRIMARY_GRADIENT } : undefined;

  return (
    <CspButton
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-variant={canonical}
      data-size={size}
      style={{ ...primaryStyle, ...style }}
      className={cn(
        // Base — layout, typography, focus, motion
        'dashboard-button dashboard-control relative inline-flex items-center justify-center rounded-md font-medium',
        'transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-white',
        // `link` opts out of sizing padding so inline usage stays flush
        canonical === 'link' ? 'h-auto min-h-0 p-0 text-sm gap-1' : sizeClasses[size],
        variantClasses[canonical],
        emphasizeClass,
        // Disabled is driven by :disabled selectors in the variant classes;
        // this layer blocks the pointer and prevents the active shadow snap.
        isDisabled && 'cursor-not-allowed pointer-events-none',
        className,
      )}
      {...rest}
    >
      {/* Loading overlay preserves width: the label renders invisible so the
          button doesn't collapse, and the spinner centers on top. */}
      {loading ? (
        <>
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner size="sm" />
          </span>
          <span className="invisible inline-flex items-center gap-2">
            {icon ? <span className="shrink-0">{icon}</span> : null}
            {children}
          </span>
        </>
      ) : (
        <>
          {icon ? <span className="shrink-0">{icon}</span> : null}
          {children}
        </>
      )}
    </CspButton>
  );
}

export default Button;
export type { Variant, Size, ButtonProps };
