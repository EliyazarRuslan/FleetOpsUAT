'use client';

import { cn } from '@/lib/utils';

interface SettingsSectionProps {
  /** Small tag shown above the title. Optional. */
  eyebrow?: string;
  /** Primary section title. */
  title: string;
  /** Supporting helper copy rendered below the title. */
  description?: React.ReactNode;
  /** Right-aligned actions rendered beside the heading on wider screens. */
  actions?: React.ReactNode;
  /**
   * Full-width toolbar row rendered below the header (and above the body).
   * Use for search inputs, filter selects, date ranges, or other
   * controls that need more horizontal room than `actions` can provide.
   */
  toolbar?: React.ReactNode;
  /** Section body. */
  children: React.ReactNode;
  className?: string;
}

/**
 * Canonical layout wrapper for Settings panes.
 *
 * Provides consistent heading typography (eyebrow + title + description)
 * and vertical rhythm. Replaces the previous pattern of `<div className=""><h2>…</h2><p>…</p>…</div>`
 * scattered across every section in `settings/page.tsx` (ISS-021 / ISS-036).
 *
 * Slots:
 * - `actions` — compact buttons rendered next to the heading on wider screens.
 * - `toolbar` — full-width row (below the header) for search bars, filter rails,
 *   date pickers, etc. Added in Track G to support `AuditLog` / `FieldPermissions`.
 */
export default function SettingsSection({
  eyebrow,
  title,
  description,
  actions,
  toolbar,
  children,
  className,
}: SettingsSectionProps) {
  return (
    <section className={cn('space-y-4', className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className="label-eyebrow">{eyebrow}</p>}
          <h2 className="mt-1 text-lg font-semibold text-ink">{title}</h2>
          {description && (
            <p className="mt-1 text-xs text-neutral-500">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>
        )}
      </div>
      {toolbar && <div data-toolbar className="flex flex-col items-stretch sm:flex-row sm:items-center gap-2">{toolbar}</div>}
      {children}
    </section>
  );
}
