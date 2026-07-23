'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import { FIELD_MODULES, MODULE_READ_FIELD, MODULE_CREATE_FIELD } from '../_lib/types';
import { useRoles, roleLabel } from '../_lib/useRoles';

type PermMatrix = Record<string, Record<string, Record<string, boolean>>>;

interface UpsertPayload {
  role: string;
  module: string;
  fields: { fieldName: string; canEdit: boolean }[];
}

/** Per-role read/write access control. Field edits are DENY-by-default on the
 *  server (`filterEditableFields`) — a field is editable only when explicitly
 *  granted here. Module read/create access is allow-by-default and revocable. */
export default function FieldPermissionsSection() {
  const queryClient = useQueryClient();
  const { roles } = useRoles();
  const [selectedRole, setSelectedRole] = useState('cce');

  const { data } = useQuery<{ success: boolean; data: PermMatrix }>({
    queryKey: ['field-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/settings/field-permissions');
      if (!res.ok) throw new Error('Failed to load field permissions');
      return res.json();
    },
  });

  const upsertMutation = useMutation({
    mutationFn: async (payload: UpsertPayload) => {
      const res = await fetch('/api/settings/field-permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error('Failed to save permission');
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['field-permissions'] }),
  });

  const perms = data?.data ?? {};
  const rolePerms = perms[selectedRole] ?? {};

  const setFields = (module: string, fields: { fieldName: string; canEdit: boolean }[]) =>
    upsertMutation.mutate({ role: selectedRole, module, fields });

  return (
    <SettingsSection
      eyebrow="Access control"
      title="Read & Write Access"
      description="Control what each role can see and change. Editing is deny-by-default: a role can only save a field once it is granted here. Read and Create are allowed until you switch them off."
      toolbar={
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
          <label htmlFor="field-perm-role" className="label-th shrink-0">Role</label>
          <select
            id="field-perm-role"
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none rounded-lg border border-neutral-200 px-3 text-xs"
          >
            {roles.filter((r) => !r.hidden).map((r) => <option key={r.key} value={r.key}>{roleLabel(r)}</option>)}
          </select>
          {selectedRole === 'super_admin' && <span className="text-xs text-emerald-600 font-medium basis-full sm:basis-auto">Super Admin bypasses all checks — full read &amp; write everywhere</span>}
        </div>
      }
    >
      {selectedRole !== 'super_admin' && FIELD_MODULES.map((mod) => {
        const modPerms = rolePerms[mod.module] ?? {};
        // Module read/create: allow-by-default — denied only by an explicit false sentinel.
        const canView = modPerms[MODULE_READ_FIELD] !== false;
        const canCreate = modPerms[MODULE_CREATE_FIELD] !== false;
        const grantedCount = mod.fields.filter((f) => modPerms[f.key] === true).length;

        return (
          <div key={mod.module} className="card overflow-hidden p-0">
            <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex flex-wrap items-center gap-x-4 gap-y-2">
              <h3 className="text-xs font-semibold text-charcoal">{mod.label}</h3>
              <span className="text-[11px] text-neutral-500">{grantedCount}/{mod.fields.length} fields editable</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <AccessToggle
                  label="Read"
                  on={canView}
                  offHint="hidden"
                  onClick={() => setFields(mod.module, [{ fieldName: MODULE_READ_FIELD, canEdit: !canView }])}
                />
                <AccessToggle
                  label="Create"
                  on={canCreate}
                  offHint="blocked"
                  onClick={() => setFields(mod.module, [{ fieldName: MODULE_CREATE_FIELD, canEdit: !canCreate }])}
                />
                <span className="h-4 w-px bg-neutral-200" aria-hidden />
                <button
                  type="button"
                  onClick={() => setFields(mod.module, mod.fields.map((f) => ({ fieldName: f.key, canEdit: true })))}
                  className="interactive rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700"
                >
                  Grant all
                </button>
                <button
                  type="button"
                  onClick={() => setFields(mod.module, mod.fields.map((f) => ({ fieldName: f.key, canEdit: false })))}
                  className="interactive rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-medium text-red-700"
                >
                  Revoke all
                </button>
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {mod.fields.map((field) => {
                  // Deny-by-default — editable only with an explicit grant,
                  // matching filterEditableFields() on the server.
                  const isGranted = modPerms[field.key] === true;
                  return (
                    <button
                      key={field.key}
                      type="button"
                      onClick={() => setFields(mod.module, [{ fieldName: field.key, canEdit: !isGranted }])}
                      className={`interactive flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${isGranted ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-neutral-200 bg-neutral-50 text-neutral-500'}`}
                    >
                      <span className={`h-4 w-4 rounded flex items-center justify-center text-xs font-bold ${isGranted ? 'bg-emerald-500 text-white' : 'bg-neutral-300 text-white'}`}>
                        {isGranted ? '✓' : '–'}
                      </span>
                      {field.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] text-neutral-400">Grey fields are read-only for this role until granted.</p>
            </div>
          </div>
        );
      })}
    </SettingsSection>
  );
}

interface AccessToggleProps {
  label: string;
  on: boolean;
  offHint: string;
  onClick: () => void;
}

function AccessToggle({ label, on, offHint, onClick }: AccessToggleProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`interactive flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${on ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}`}
    >
      <span className={`h-2 w-2 rounded-full ${on ? 'bg-emerald-500' : 'bg-red-400'}`} aria-hidden />
      {label}: {on ? 'allowed' : offHint}
    </button>
  );
}
