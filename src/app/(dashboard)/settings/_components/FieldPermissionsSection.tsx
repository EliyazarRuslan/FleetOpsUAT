'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import { ROLES, FIELD_MODULES } from '../_lib/types';

/** Per-role field-level edit permissions matrix. */
export default function FieldPermissionsSection() {
  const queryClient = useQueryClient();
  const [selectedRole, setSelectedRole] = useState('customer_service');

  const { data } = useQuery<{ success: boolean; data: Record<string, Record<string, Record<string, boolean>>> }>({
    queryKey: ['field-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/settings/field-permissions');
      if (!res.ok) throw new Error('Failed to load field permissions');
      return res.json();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (payload: { role: string; module: string; fieldName: string; canEdit: boolean }) => {
      const res = await fetch('/api/settings/field-permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['field-permissions'] }),
  });

  const perms = data?.data ?? {};
  const rolePerms = perms[selectedRole] ?? {};

  return (
    <SettingsSection
      eyebrow="Access control"
      title="Field Permissions"
      description="Control which fields each role can edit. Unchecked fields are read-only for the selected role."
      toolbar={
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
          <label htmlFor="field-perm-role" className="label-th shrink-0">Role</label>
          <select
            id="field-perm-role"
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none rounded-lg border border-neutral-200 px-3 text-xs"
          >
            {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
          </select>
          {selectedRole === 'super_admin' && <span className="text-xs text-emerald-600 font-medium basis-full sm:basis-auto">Super Admin can edit all fields</span>}
        </div>
      }
    >
      {selectedRole !== 'super_admin' && FIELD_MODULES.map((mod) => (
        <div key={mod.module} className="card overflow-hidden p-0">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
            <h3 className="text-xs font-semibold text-charcoal">{mod.label}</h3>
          </div>
          <div className="px-4 py-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {mod.fields.map((field) => {
                // Default: allowed (true) unless explicitly denied
                const isAllowed = rolePerms[mod.module]?.[field.key] !== false;
                return (
                  <button
                    key={field.key}
                    type="button"
                    onClick={() => toggleMutation.mutate({ role: selectedRole, module: mod.module, fieldName: field.key, canEdit: !isAllowed })}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${isAllowed ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}`}
                  >
                    <span className={`h-4 w-4 rounded flex items-center justify-center text-xs font-bold ${isAllowed ? 'bg-emerald-500 text-white' : 'bg-red-400 text-white'}`}>
                      {isAllowed ? '✓' : '✗'}
                    </span>
                    {field.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ))}
    </SettingsSection>
  );
}
