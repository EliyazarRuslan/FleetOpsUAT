'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import { ROLES, MODULES, MODULE_LABELS } from '../_lib/types';

/** Per-role module access matrix with click-to-toggle cells. */
export default function ModuleAccessSection() {
  const queryClient = useQueryClient();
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

  const accessMatrix = data?.data?.access ?? {};

  return (
    <SettingsSection
      eyebrow="Access control"
      title="Module Access"
      description="Control which roles can open which modules. Toggle a cell to grant or revoke access."
    >
      {/* Mobile card view */}
      <div className="md:hidden space-y-3">
        {ROLES.map((r) => (
          <div key={r} className="card p-4">
            <p className="text-sm font-semibold text-charcoal capitalize mb-3">
              {r.replace(/_/g, ' ')}
            </p>
            <div className="flex flex-wrap gap-2">
              {MODULES.map((m) => {
                const hasAccess = accessMatrix[r]?.[m] ?? false;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleModule.mutate({ role: r, module: m, hasAccess: !hasAccess })}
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
            {ROLES.map((r) => (
              <tr key={r} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-medium text-charcoal capitalize sticky left-0 bg-white z-10">
                  {r.replace(/_/g, ' ')}
                </td>
                {MODULES.map((m) => {
                  const hasAccess = accessMatrix[r]?.[m] ?? false;
                  return (
                    <td key={m} className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => toggleModule.mutate({ role: r, module: m, hasAccess: !hasAccess })}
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
    </SettingsSection>
  );
}
