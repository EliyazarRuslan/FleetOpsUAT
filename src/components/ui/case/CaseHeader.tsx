'use client';

import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import { RowActions, type RowAction } from '@/components/ui/table';

export interface CasePrimaryAction {
  label: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** Screen-reader name when the label alone is too terse. */
  ariaLabel?: string;
  /** Shown as a tooltip, e.g. why the action is disabled. */
  title?: string;
}

interface CaseHeaderProps {
  /** Small caps line above the plate, e.g. "Recovery case". */
  eyebrow?: string;
  /** Vehicle plate — never truncated. */
  plate: string | null | undefined;
  model?: string | null;
  /** The case's one status chip (a StatusBadge). */
  status?: ReactNode;
  /** Secondary chips / text under the plate (category, urgency, holder). */
  meta?: ReactNode;
  /** The one visible action. */
  primaryAction?: CasePrimaryAction | null;
  /** Everything else, behind "⋮". */
  menu?: RowAction[];
}

/**
 * Header for any case detail (recovery, completed job, accident, workshop job):
 * plate (never truncated), model, status chip, one primary action and an
 * optional "⋮" menu. Pass it as a Dialog `header` for drawers, or as
 * CaseDetail's `header` on a page.
 */
export default function CaseHeader({ eyebrow, plate, model, status, meta, primaryAction, menu }: CaseHeaderProps) {
  const items = menu ?? [];
  const name = plate?.trim() || 'Case';
  return (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        {eyebrow && <p className="label-th">{eyebrow}</p>}
        <h2 className="flex min-w-0 items-baseline gap-x-2 text-lg font-semibold text-charcoal">
          <span className="shrink-0 whitespace-nowrap tabular-nums">{name}</span>
          {model && (
            <span className="min-w-0 truncate text-sm font-normal text-neutral-500" title={model}>
              {model}
            </span>
          )}
        </h2>
        {(status || meta) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {status}
            {meta}
          </div>
        )}
      </div>
      {(primaryAction || items.length > 0) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {primaryAction && (
            <Button
              variant="primary"
              size="sm"
              onClick={primaryAction.onClick}
              loading={primaryAction.loading}
              disabled={primaryAction.disabled}
              aria-label={primaryAction.ariaLabel}
              title={primaryAction.title}
            >
              {primaryAction.label}
            </Button>
          )}
          {items.length > 0 && <RowActions ariaLabel={`More actions for ${name}`} items={items} />}
        </div>
      )}
    </div>
  );
}
