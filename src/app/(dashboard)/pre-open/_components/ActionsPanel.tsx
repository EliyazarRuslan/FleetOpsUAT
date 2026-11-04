'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { actionsEditable } from '@/lib/preopen/lifecycle';
import { ACTION_CATEGORIES, PREOPEN_MODULE } from '@/lib/preopen/types';
import { detailKey, isConflict, useActionMutations, type PreopenCheckDetail } from '../_lib/api';
import { CATEGORY_LABEL } from '../_lib/format';
import { isPickable } from '../_lib/actionRules';
import ActionRow, { type RowCan, type RunOp } from './ActionRow';
import AddActionForm, { type NewAction } from './AddActionForm';
import PreopenSection from './PreopenSection';

interface ActionsPanelProps {
  view: PreopenCheckDetail;
  /** Action ids picked for the workshop card (Task 3.17), in check order. */
  selected: readonly string[];
  onSelectionChange: (ids: string[]) => void;
}

interface AuthMe { data?: { id?: unknown } }

/** The signed-in user's id (disables Verify on their own work, owner decision Q5); null until known. */
function useMyUserId(): number | null {
  const { data } = useQuery<AuthMe>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const id = data?.data?.id;
  return typeof id === 'number' ? id : null;
}

function ConflictBanner({ onReload }: { onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">
      <span>Someone else changed this pre-open check.</span>
      <Button variant="command" size="sm" onClick={onReload}>Reload</Button>
    </div>
  );
}

function useRowCan(view: PreopenCheckDetail): RowCan & { add: boolean } {
  const { canDo } = useModulePermissions(PREOPEN_MODULE);
  const editable = actionsEditable(view.status);
  const manage = editable && canDo('preopen:manage-actions');
  return {
    manage,
    add: manage,
    waive: editable && canDo('preopen:waive-action'),
    review: view.status === 'READY_FOR_QC' && canDo('preopen:qc-sign'),
    pick: editable && canDo('preopen:workshop'),
  };
}

/**
 * Prep actions grouped by category, with the ops the caller may run. Every op
 * sends the check's rowVersion; a 409 conflict raises the reload banner (the
 * drawer remounts on the fresh rowVersion, which clears it).
 */
export default function ActionsPanel({ view, selected, onSelectionChange }: ActionsPanelProps) {
  const qc = useQueryClient();
  const can = useRowCan(view);
  const myUserId = useMyUserId();
  const { add, op } = useActionMutations(view);
  const [conflict, setConflict] = useState(false);

  const onError = (error: unknown) => {
    if (isConflict(error)) setConflict(true);
    toast.error(plainErrorMessage(error));
  };
  const run: RunOp = (args, after) => op.mutate(args, { onError, onSettled: after });
  const onAdd = (a: NewAction, after: () => void) => add.mutate(a, { onError, onSuccess: after });
  const picked = new Set(selected);
  const onPick = (id: string) => {
    const next = new Set(picked.has(id) ? selected.filter((s) => s !== id) : [...selected, id]);
    onSelectionChange(view.actions.filter((a) => next.has(a.id)).map((a) => a.id));
  };
  const pickColumn = view.actions.some((a) => isPickable(a, can));
  const groups = ACTION_CATEGORIES
    .map((category) => ({ category, items: view.actions.filter((a) => a.category === category) }))
    .filter((g) => g.items.length > 0);

  return (
    <PreopenSection title="Prep actions">
      {conflict && <ConflictBanner onReload={() => void qc.invalidateQueries({ queryKey: detailKey(view.id) })} />}
      {groups.length === 0 && <p className="text-sm text-neutral-600">No prep actions — this check goes straight to QC.</p>}
      {groups.map(({ category, items }) => (
        <div key={category} className="flex flex-col">
          <h4 className="text-xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">{CATEGORY_LABEL[category]}</h4>
          <ul aria-label={CATEGORY_LABEL[category]} className="flex flex-col">
            {items.map((a) => (
              <ActionRow
                key={a.id}
                action={a}
                can={can}
                myUserId={myUserId}
                picked={picked.has(a.id)}
                pickColumn={pickColumn}
                onPick={onPick}
                run={run}
                pending={op.isPending ? op.variables ?? null : null}
              />
            ))}
          </ul>
        </div>
      ))}
      {can.add && <AddActionForm pending={add.isPending} onAdd={onAdd} />}
    </PreopenSection>
  );
}
