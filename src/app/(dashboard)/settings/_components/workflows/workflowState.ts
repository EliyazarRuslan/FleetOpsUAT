import { plural } from '@/lib/format/number';
import type { WorkflowProcess } from './useWorkflowAdmin';

/**
 * One user-facing state for a workflow process. The table keeps two flags:
 * the engine routes new work only to a process that is `enabled AND active`
 * (getActiveProcessByObject), and resolves in-flight work by `enabled` alone
 * (getProcessByKey). So "Active" = both on, "Draft" = anything else, and going
 * back to Draft clears only `active` — work already in flight keeps resolving.
 */
export type ProcessState = 'DRAFT' | 'ACTIVE';

type Flags = Pick<WorkflowProcess, 'enabled' | 'active'>;

export const PROCESS_STATE_LABEL: Record<ProcessState, string> = { DRAFT: 'Draft', ACTIVE: 'Active' };

export function processState(p: Flags): ProcessState {
  return p.enabled && p.active ? 'ACTIVE' : 'DRAFT';
}

export function statePatch(state: ProcessState): Partial<Flags> {
  return state === 'ACTIVE' ? { enabled: true, active: true } : { active: false };
}

/** True when a staged state differs from what is saved. `null` = not staged. */
export function stateChanged(saved: Flags, staged: ProcessState | null): boolean {
  return staged !== null && staged !== processState(saved);
}

/** Primary button text for the drawer's save step. */
export function publishLabel(resulting: ProcessState, changes: number): string {
  const n = `${changes} ${plural(changes, 'change')}`;
  return resulting === 'ACTIVE' ? `Publish ${n}` : `Save draft (${n})`;
}
