'use client';

import { useState } from 'react';
import type { CasePrimaryAction } from '@/components/ui/case/CaseHeader';
import type { RowAction } from '@/components/ui/table';
import { registerOfSection, type AccidentAction } from '@/lib/accidentCases';
import type { AccidentRow } from './types';

/** Lifecycle action → access-catalog action key on the `accidents` module. */
const ACTION_PERMISSION: Record<AccidentAction, string> = {
  REPAIR_DONE: 'mark-repair-done',
  MARK_BILLED: 'mark-billed',
  CLOSE_MX: 'close-mx',
  REOPEN: 'reopen',
};

const NO_PERMISSION = 'Not permitted for your role';

/** Contextual lifecycle buttons per state — the automation entry points. */
export function actionsFor(section: string | null): Array<{ action: AccidentAction; label: string }> {
  const s = section ?? 'Active Backlog';
  if (registerOfSection(s) === 'BACKLOG') {
    if (s === 'REPAIR DONE PENDING FOR BILLING') {
      return [
        { action: 'MARK_BILLED', label: 'Mark billed → repair done' },
        { action: 'REOPEN', label: 'Reopen repair' },
      ];
    }
    return [{ action: 'REPAIR_DONE', label: 'Mark repair done' }];
  }
  if (s === 'Case done and MX Closed') return [{ action: 'REOPEN', label: 'Reopen case' }];
  return [
    { action: 'CLOSE_MX', label: 'Close MX' },
    { action: 'REOPEN', label: 'Reopen case' },
  ];
}

export type AccidentActionRunner = (id: string, action: AccidentAction) => Promise<void>;

/**
 * Lifecycle actions for the case drawer header: the first is the one visible
 * action, the rest sit behind "⋮". They run immediately (not staged) and move
 * the case between groups / registers.
 */
export function useAccidentLifecycle(row: AccidentRow, onAction: AccidentActionRunner | undefined, canDo: (action: string) => boolean) {
  const [busy, setBusy] = useState<AccidentAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: AccidentAction) => {
    if (!onAction || busy) return;
    setBusy(action);
    setError(null);
    try {
      await onAction(row.id, action);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  const items = onAction
    ? actionsFor(row.section).map(({ action, label }) => {
        const permitted = canDo(ACTION_PERMISSION[action]);
        return {
          action,
          label,
          disabled: busy != null || !permitted,
          ariaLabel: permitted ? `${label} for ${row.vehicleNo}` : `${label} — ${NO_PERMISSION.toLowerCase()}`,
          title: permitted ? undefined : NO_PERMISSION,
          onClick: () => void run(action),
        };
      })
    : [];
  const [first, ...rest] = items;
  const primary: CasePrimaryAction | null = first
    ? { label: first.label, onClick: first.onClick, loading: busy === first.action, disabled: first.disabled, ariaLabel: first.ariaLabel, title: first.title }
    : null;
  const menu: RowAction[] = rest.map((a) => ({ label: busy === a.action ? 'Working…' : a.label, disabled: a.disabled, ariaLabel: a.ariaLabel, onClick: a.onClick }));
  return { primary, menu, error };
}
