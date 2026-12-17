'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { roleTone } from '../../_lib/types';
import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import { roleLabel, type RoleEntry } from '../../_lib/useRoles';
import type { SemanticTone } from '@/components/ui/StatusBadge';
import RoleActionConfirm, { type PendingRoleAction } from './RoleActionConfirm';

const TONE_DOT: Record<SemanticTone, string> = {
  success: 'bg-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  neutral: 'bg-neutral-400',
};

const dotClass = (role: string): string => TONE_DOT[roleTone(role) as SemanticTone] ?? TONE_DOT.neutral;

interface RoleRailProps {
  roles: RoleEntry[];
  selected: string;
  onSelect: (key: string) => void;
  /** True while the grants pane has unsaved edits: delete/hide would race them. */
  lifecycleBlocked?: boolean;
}

const UNSAVED_ROLE_ACTION = 'Save or discard your access changes before deleting or hiding a role.';

/**
 * Role rail — picks the role whose grants the main pane edits, and owns role
 * lifecycle (create custom, delete custom, hide/restore built-in). System Admin
 * is pinned first because it bypasses every check.
 */
export default function RoleRail({ roles, selected, onSelect, lifecycleBlocked = false }: RoleRailProps) {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [actionError, setActionError] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingRoleAction | null>(null);

  const { data: usersData } = useSettingsUsers();
  const userCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of usersData?.data ?? []) {
      for (const r of u.roles?.length ? u.roles : [u.role]) {
        counts[r] = (counts[r] ?? 0) + 1;
      }
    }
    return counts;
  }, [usersData]);

  const invalidateRoles = () => queryClient.invalidateQueries({ queryKey: ['settings-roles'] });

  const createRole = useMutation({
    mutationFn: async (label: string) => postRole('/api/settings/roles', 'POST', { label }),
    onSuccess: () => {
      setNewLabel('');
      setCreating(false);
      setActionError('');
      invalidateRoles();
    },
    onError: (err) => setActionError(errText(err, 'Failed to create role')),
  });

  const deleteRole = useMutation({
    mutationFn: async (key: string) => postRole(`/api/settings/roles/${encodeURIComponent(key)}`, 'DELETE'),
    onSuccess: () => {
      setActionError('');
      invalidateRoles();
      queryClient.invalidateQueries({ queryKey: ['field-permissions'] });
    },
    onError: (err) => setActionError(errText(err, 'Failed to delete role')),
  });

  const setHidden = useMutation({
    mutationFn: async ({ key, hidden }: { key: string; hidden: boolean }) =>
      postRole(`/api/settings/roles/${encodeURIComponent(key)}`, 'PATCH', { hidden }),
    onSuccess: () => {
      setActionError('');
      invalidateRoles();
    },
    onError: (err) => setActionError(errText(err, 'Failed to update role')),
  });

  const requestAction = (action: PendingRoleAction) => {
    if (lifecycleBlocked) { setActionError(UNSAVED_ROLE_ACTION); return; }
    setActionError('');
    setPendingAction(action);
  };
  const handleDelete = (r: RoleEntry) => requestAction({ kind: 'delete', role: r });
  const handleHide = (r: RoleEntry) => requestAction({ kind: 'hide', role: r });

  function runAction({ kind, role }: PendingRoleAction) {
    setPendingAction(null);
    if (selected === role.key) onSelect('super_admin');
    if (kind === 'delete') deleteRole.mutate(role.key);
    else setHidden.mutate({ key: role.key, hidden: true });
  }

  const visible = roles.filter((r) => !r.hidden);
  const hidden = roles.filter((r) => r.hidden);
  // System Admin first — it bypasses every check, so it frames the list.
  const ordered = [
    ...visible.filter((r) => r.key === 'super_admin'),
    ...visible.filter((r) => r.key !== 'super_admin'),
  ];

  return (
    <div className="lg:sticky lg:top-4 space-y-3">
      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-2.5">
          <p className="label-th">Roles</p>
          <span className="text-2xs text-neutral-500">{visible.length}</span>
        </div>

        <ul className="max-h-[26rem] overflow-y-auto py-1 lg:max-h-none">
          {ordered.map((r) => {
            const isActive = r.key === selected;
            const count = userCounts[r.key] ?? 0;
            return (
              <li key={r.key} className="group flex items-stretch">
                <button
                  type="button"
                  onClick={() => onSelect(r.key)}
                  aria-current={isActive ? 'true' : undefined}
                  className={`interactive dashboard-touch flex min-h-10 min-w-0 flex-1 items-center gap-2 border-l-2 px-3 py-2 text-left text-xs transition-colors lg:min-h-0 ${
                    isActive
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] font-semibold text-ink'
                      : 'border-transparent font-medium text-neutral-500 hover:bg-[var(--color-muted-bg)] hover:text-ink'
                  }`}
                >
                  <span className={`size-1.5 shrink-0 rounded-full ${dotClass(r.key)}`} aria-hidden />
                  <span className="min-w-0 flex-1 break-words">{roleLabel(r)}</span>
                  {count > 0 && (
                    <span className="shrink-0 rounded-sm bg-surface-raised px-1.5 py-0.5 text-3xs font-semibold text-neutral-500 tabular-nums ring-1 ring-[var(--color-warm-border)]">
                      {count}
                    </span>
                  )}
                </button>
                {!r.builtIn && (
                  <IconButton
                    label={`Delete role ${roleLabel(r)}`}
                    onClick={() => handleDelete(r)}
                    hoverClass="hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                    path="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                  />
                )}
                {r.builtIn && r.key !== 'super_admin' && (
                  <IconButton
                    label={`Hide role ${roleLabel(r)} (users keep access; restorable)`}
                    onClick={() => handleHide(r)}
                    hoverClass="hover:bg-neutral-100 hover:text-ink"
                    path="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
                  />
                )}
              </li>
            );
          })}
        </ul>

        <div className="border-t border-[var(--color-warm-border)] p-3">
          {creating ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newLabel.trim().length >= 2) createRole.mutate(newLabel.trim());
              }}
            >
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Claims Officer"
                aria-label="New role name"
                autoFocus
                className="h-9 w-full rounded-md border border-[var(--color-warm-border)] px-3 text-xs focus:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={createRole.isPending || newLabel.trim().length < 2}
                  className={`interactive touch-hit flex-1 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-[var(--color-on-primary)] ${DISABLED_CONTROL}`}
                >
                  {createRole.isPending ? 'Creating…' : 'Create'}
                </button>
                <button
                  type="button"
                  onClick={() => { setCreating(false); setNewLabel(''); setActionError(''); }}
                  className="interactive touch-hit rounded-md border border-[var(--color-warm-border)] px-3 py-1.5 text-xs font-medium text-neutral-600"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="interactive dashboard-touch flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--color-warm-border)] px-3 py-2 text-xs font-semibold text-[var(--color-primary-accessible)] hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)]"
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              Create Role
            </button>
          )}
          {actionError && <p className="mt-2 text-2xs text-[var(--status-danger-fg)]">{actionError}</p>}
        </div>
      </div>

      {/* Hidden built-ins — cosmetic only; holders keep their access. */}
      {hidden.length > 0 && (
        <div className="card p-3">
          <p className="label-th mb-2">Hidden roles</p>
          <div className="flex flex-wrap gap-1.5">
            {hidden.map((r) => (
              <span key={r.key} className="inline-flex items-center gap-1 rounded-sm border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2 py-0.5 text-2xs text-neutral-500">
                {roleLabel(r)}
                <button
                  type="button"
                  onClick={() => setHidden.mutate({ key: r.key, hidden: false })}
                  aria-label={`Restore role ${roleLabel(r)}`}
                  className="interactive touch-hit rounded px-1 font-semibold text-[var(--color-primary-accessible)] hover:bg-[var(--color-primary-100)]"
                >
                  Restore
                </button>
              </span>
            ))}
          </div>
          <p className="mt-2 text-2xs text-neutral-500">Hidden roles disappear from this rail and every role picker. Users holding them keep their access.</p>
        </div>
      )}

      <RoleActionConfirm pending={pendingAction} onClose={() => setPendingAction(null)} onConfirm={runAction} />
    </div>
  );
}

interface IconButtonProps {
  label: string;
  onClick: () => void;
  hoverClass: string;
  path: string;
}

/** Row affordance — revealed on hover, always reachable by keyboard. */
function IconButton({ label, onClick, hoverClass, path }: IconButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`interactive touch-hit shrink-0 px-2 text-neutral-500 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 ${hoverClass}`}
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={path} />
      </svg>
    </button>
  );
}

async function postRole(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Request failed');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Request failed');
  return json;
}

const errText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
