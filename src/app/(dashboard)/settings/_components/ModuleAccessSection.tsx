'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import { MODULES, MODULE_LABELS } from '../_lib/types';
import { useRoles, roleLabel, type RoleEntry } from '../_lib/useRoles';

/** Per-role module access matrix with click-to-toggle cells, plus custom
 *  role create/delete (built-in roles are fixed in code and undeletable). */
export default function ModuleAccessSection() {
  const queryClient = useQueryClient();
  const { roles } = useRoles();
  const [creating, setCreating] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [actionError, setActionError] = useState('');

  const { data } = useQuery<{ success: boolean; data: { modules: string[]; access: Record<string, Record<string, boolean>> } }>({
    queryKey: ['settings-modules'],
    queryFn: async () => {
      const res = await fetch('/api/settings/modules');
      if (!res.ok) throw new Error('Failed to load module access');
      return res.json();
    },
  });

  const toggleModule = useMutation({
    mutationFn: async (payload: { role: string; module: string; hasAccess: boolean }) => {
      const res = await fetch('/api/settings/modules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-modules'] }),
  });

  const createRole = useMutation({
    mutationFn: async (label: string) => {
      const res = await fetch('/api/settings/roles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to create role');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to create role');
      return json;
    },
    onSuccess: () => {
      setNewLabel('');
      setCreating(false);
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['settings-roles'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to create role'),
  });

  const deleteRole = useMutation({
    mutationFn: async (key: string) => {
      const res = await fetch(`/api/settings/roles/${encodeURIComponent(key)}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to delete role');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to delete role');
      return json;
    },
    onSuccess: () => {
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['settings-roles'] });
      queryClient.invalidateQueries({ queryKey: ['settings-modules'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to delete role'),
  });

  const setHidden = useMutation({
    mutationFn: async ({ key, hidden }: { key: string; hidden: boolean }) => {
      const res = await fetch(`/api/settings/roles/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to update role');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to update role');
      return json;
    },
    onSuccess: () => {
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['settings-roles'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to update role'),
  });

  function handleDelete(r: RoleEntry) {
    if (!window.confirm(`Delete role "${roleLabel(r)}"? Its module access and field permissions are removed too.`)) return;
    deleteRole.mutate(r.key);
  }

  function handleHide(r: RoleEntry) {
    if (!window.confirm(`Hide "${roleLabel(r)}" from this matrix and all role pickers? Users holding it keep their access; you can restore it anytime.`)) return;
    setHidden.mutate({ key: r.key, hidden: true });
  }

  const accessMatrix = data?.data?.access ?? {};
  const visibleRoles = roles.filter((r) => !r.hidden);
  const hiddenRoles = roles.filter((r) => r.hidden);

  const roleName = (r: RoleEntry) => (
    <span className="inline-flex items-center gap-1.5">
      {roleLabel(r)}
      {!r.builtIn && (
        <button
          type="button"
          onClick={() => handleDelete(r)}
          title={`Delete role ${roleLabel(r)}`}
          aria-label={`Delete role ${roleLabel(r)}`}
          className="interactive rounded p-0.5 text-neutral-300 hover:bg-red-50 hover:text-red-600"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
          </svg>
        </button>
      )}
      {r.builtIn && r.key !== 'super_admin' && (
        <button
          type="button"
          onClick={() => handleHide(r)}
          title={`Hide role ${roleLabel(r)} (users keep access; restorable)`}
          aria-label={`Hide role ${roleLabel(r)}`}
          className="interactive rounded p-0.5 text-neutral-300 hover:bg-neutral-100 hover:text-charcoal"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
          </svg>
        </button>
      )}
    </span>
  );

  return (
    <SettingsSection
      eyebrow="Access control"
      title="Module Access"
      description="Control which roles can open which modules. Toggle a cell to grant or revoke access. Custom roles can be created here and assigned to users in the Users section."
      toolbar={
        <div className="flex flex-wrap items-center gap-2 w-full">
          {creating ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newLabel.trim().length >= 2) createRole.mutate(newLabel.trim());
              }}
            >
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Role name, e.g. Claims Officer"
                aria-label="New role name"
                autoFocus
                className="h-9 sm:h-8 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
              />
              <button
                type="submit"
                disabled={createRole.isPending || newLabel.trim().length < 2}
                className="interactive rounded-lg bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
              >
                {createRole.isPending ? 'Creating…' : 'Create'}
              </button>
              <button
                type="button"
                onClick={() => { setCreating(false); setNewLabel(''); setActionError(''); }}
                className="interactive rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600"
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="interactive inline-flex items-center gap-1 rounded-lg bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black"
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              Create Role
            </button>
          )}
          {actionError && <span className="text-xs text-red-600">{actionError}</span>}
        </div>
      }
    >
      {/* Mobile card view */}
      <div className="md:hidden space-y-3">
        {visibleRoles.map((r) => (
          <div key={r.key} className="card p-4">
            <p className="text-sm font-semibold text-charcoal mb-3">{roleName(r)}</p>
            <div className="flex flex-wrap gap-2">
              {MODULES.map((m) => {
                const hasAccess = accessMatrix[r.key]?.[m] ?? false;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleModule.mutate({ role: r.key, module: m, hasAccess: !hasAccess })}
                    role="switch"
                    aria-checked={hasAccess}
                    className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${hasAccess ? 'bg-emerald-100 text-emerald-700' : 'bg-neutral-100 text-neutral-400'}`}
                  >
                    {MODULE_LABELS[m] ?? m.slice(1).replace(/-/g, ' ')}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table view */}
      <div className="card p-0 overflow-x-auto hidden md:block">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-4 py-3 text-left label-th sticky left-0 bg-neutral-50/80 z-10">Role</th>
              {MODULES.map((m) => <th key={m} className="p-3 label-th text-center whitespace-nowrap">{MODULE_LABELS[m] ?? m.slice(1).replace(/-/g, ' ')}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {visibleRoles.map((r) => (
              <tr key={r.key} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-medium text-charcoal sticky left-0 bg-white z-10 whitespace-nowrap">
                  {roleName(r)}
                </td>
                {MODULES.map((m) => {
                  const hasAccess = accessMatrix[r.key]?.[m] ?? false;
                  return (
                    <td key={m} className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => toggleModule.mutate({ role: r.key, module: m, hasAccess: !hasAccess })}
                        role="switch"
                        aria-checked={hasAccess}
                        className={`inline-flex h-11 w-11 lg:h-9 lg:w-9 items-center justify-center rounded-lg text-xs font-bold transition-colors ${hasAccess ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'}`}
                      >
                        {hasAccess ? '✓' : '—'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Hidden built-in roles — restorable anytime; hiding never removes a
          user's access, it only removes the role from admin UI lists. */}
      {hiddenRoles.length > 0 && (
        <div className="card p-4">
          <p className="label-th mb-2">Hidden roles</p>
          <div className="flex flex-wrap gap-2">
            {hiddenRoles.map((r) => (
              <span key={r.key} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs text-neutral-500">
                {roleLabel(r)}
                <button
                  type="button"
                  onClick={() => setHidden.mutate({ key: r.key, hidden: false })}
                  title={`Restore role ${roleLabel(r)}`}
                  aria-label={`Restore role ${roleLabel(r)}`}
                  className="interactive rounded px-1 font-semibold text-[var(--color-primary-dark)] hover:bg-[var(--color-primary)]/10"
                >
                  Restore
                </button>
              </span>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-neutral-400">Hidden roles disappear from this matrix and role pickers. Users holding them keep their access.</p>
        </div>
      )}
    </SettingsSection>
  );
}
