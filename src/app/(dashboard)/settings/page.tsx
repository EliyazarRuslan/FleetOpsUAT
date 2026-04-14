'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: string;
  branch_id: number | null;
  status: string;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

const ROLE_COLORS: Record<string, string> = {
  super_admin: 'bg-red-100 text-red-700',
  branch_manager: 'bg-indigo-100 text-indigo-700',
  customer_service: 'bg-sky-100 text-sky-700',
  rental_officer: 'bg-teal-100 text-teal-700',
  traffic_controller: 'bg-amber-100 text-amber-700',
  workshop_staff: 'bg-orange-100 text-orange-700',
  recovery_team: 'bg-red-100 text-red-600',
  inspector: 'bg-violet-100 text-violet-700',
  driver: 'bg-neutral-200 text-neutral-600',
  finance: 'bg-emerald-100 text-emerald-700',
  wash_vendor: 'bg-cyan-100 text-cyan-700',
  cce: 'bg-pink-100 text-pink-700',
};

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce',
];

const MODULES = [
  '/command-center', '/fleet', '/bookings', '/inspections', '/traffic',
  '/workshop', '/wash-jobs', '/recoveries', '/analytics', '/settings',
];

export default function SettingsPage() {
  const [showAddUser, setShowAddUser] = useState(false);
  const [showModules, setShowModules] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('customer_service');
  const [password, setPassword] = useState('');
  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery<{ success: boolean; data: UserRow[]; moduleAccess?: Record<string, string[]>; error?: string }>({
    queryKey: ['settings-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/users');
      return res.json();
    },
  });

  const { data: moduleData } = useQuery<{ success: boolean; data: { modules: string[]; access: Record<string, Record<string, boolean>> } }>({
    queryKey: ['settings-modules'],
    queryFn: async () => {
      const res = await fetch('/api/settings/modules');
      return res.json();
    },
    enabled: showModules,
  });

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings-users'] });
      setShowAddUser(false);
      setEmail(''); setFullName(''); setRole('customer_service'); setPassword('');
    },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/settings/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-users'] }),
  });

  const toggleModule = useMutation({
    mutationFn: async (payload: { role: string; module: string; hasAccess: boolean }) => {
      const res = await fetch('/api/settings/modules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-modules'] }),
  });

  const users = data?.data ?? [];
  const accessMatrix = moduleData?.data?.access ?? {};

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader eyebrow="Settings" title="System Administration" />

      {/* System Info — stacks on mobile */}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <div className="card p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Application</p>
          <p className="mt-2 text-base sm:text-lg font-semibold text-charcoal">FleetOps Command Center</p>
          <p className="mt-1 text-xs text-neutral-500">v0.1.0 • Next.js 16 • Prisma 7</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Database</p>
          <p className="mt-2 text-base sm:text-lg font-semibold text-charcoal">GBCR_Platform</p>
          <p className="mt-1 text-xs text-neutral-500 break-all">GBITR01V.goldbell.com.sg • MSSQL</p>
        </div>
        <div className="card p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Real-time</p>
          <p className="mt-2 text-base sm:text-lg font-semibold text-charcoal">Socket.io</p>
          <p className="mt-1 text-xs text-neutral-500">Port 3002 • WebSocket</p>
        </div>
      </div>

      {/* User Management */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-charcoal">User Management</h2>
          <p className="mt-1 text-sm text-neutral-500">{users.length} users registered</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowAddUser(true)} className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800">+ Add User</button>
          <button onClick={() => setShowModules(!showModules)} className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50">{showModules ? 'Hide' : 'Module'} Access</button>
        </div>
      </div>

      {/* Add User Form */}
      {showAddUser && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Add New User</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUser.mutate({ email, fullName, role, password });
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <label className="label-th">Email *</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user@goldbell.com" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div>
              <label className="label-th">Full Name *</label>
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="John Doe" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div>
              <label className="label-th">Role *</label>
              <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none">
                {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div>
              <label className="label-th">Password *</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 8 chars" minLength={8} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddUser(false)} className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50">Cancel</button>
              <button type="submit" disabled={createUser.isPending} className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{createUser.isPending ? 'Creating...' : 'Create User'}</button>
            </div>
            {createUser.isError && <p className="sm:col-span-2 lg:col-span-4 text-xs text-red-600">{createUser.error.message}</p>}
          </form>
        </div>
      )}

      {/* Module Access Matrix */}
      {showModules && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal mb-4">Module Access by Role</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="text-left px-2 py-2 label-th">Role</th>
                  {MODULES.map((m) => <th key={m} className="px-2 py-2 label-th text-center">{m.slice(1).replace(/-/g, ' ')}</th>)}
                </tr>
              </thead>
              <tbody>
                {ROLES.map((r) => (
                  <tr key={r} className="border-t border-neutral-100">
                    <td className="px-2 py-2 font-medium text-charcoal capitalize">{r.replace(/_/g, ' ')}</td>
                    {MODULES.map((m) => {
                      const hasAccess = accessMatrix[r]?.[m] ?? false;
                      return (
                        <td key={m} className="px-2 py-2 text-center">
                          <button
                            onClick={() => toggleModule.mutate({ role: r, module: m, hasAccess: !hasAccess })}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold transition-colors ${hasAccess ? 'bg-emerald-100 text-emerald-700' : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'}`}
                            aria-label={`${r} ${hasAccess ? 'has' : 'no'} access to ${m}`}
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
          <p className="mt-3 text-xs text-neutral-400">Click to toggle access. Changes apply immediately.</p>
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : isError || data?.error ? (
          <div className="px-6 py-12 text-center text-sm text-red-500">{data?.error ?? 'Access denied — super_admin only'}</div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/50">
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">ID</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Name</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Email</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Role</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Status</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Last Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-neutral-50/50 transition-colors">
                    <td className="px-4 py-3 text-neutral-400">{u.id}</td>
                    <td className="px-4 py-3 font-semibold text-charcoal">{u.full_name}</td>
                    <td className="px-4 py-3 text-neutral-600">{u.email}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser.mutate({ id: u.id, payload: { role: e.target.value } })}
                        aria-label={`Role for ${u.full_name}`}
                        className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-charcoal focus:border-charcoal focus:outline-none"
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => updateUser.mutate({ id: u.id, payload: { status: u.status === 'active' ? 'inactive' : 'active' } })}
                        className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-red-100 text-red-700 hover:bg-red-200'}`}
                        aria-label={`Toggle ${u.full_name} status`}
                      >
                        {u.status}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-500">
                      {u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-neutral-100">
            {users.map((u) => (
              <div key={u.id} className="px-4 py-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-charcoal">{u.full_name}</p>
                    <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                  </div>
                  <span className={`shrink-0 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    {u.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ROLE_COLORS[u.role] ?? 'bg-neutral-100 text-neutral-600'}`}>
                    {u.role.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[11px] text-neutral-400">
                    {u.last_login_at ? `Last: ${new Date(u.last_login_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}` : 'Never logged in'}
                  </span>
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </div>
    </div>
  );
}
