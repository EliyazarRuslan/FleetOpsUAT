'use client';

import { useQuery } from '@tanstack/react-query';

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

export default function SettingsPage() {
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: UserRow[]; error?: string }>({
    queryKey: ['settings-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/users');
      return res.json();
    },
  });

  const users = data?.data ?? [];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Settings</p>
        <h1 className="mt-1 text-2xl font-semibold text-charcoal">System Administration</h1>
      </div>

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
      <div>
        <h2 className="text-lg font-semibold text-charcoal">User Management</h2>
        <p className="mt-1 text-sm text-neutral-500">{users.length} users registered</p>
      </div>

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
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ROLE_COLORS[u.role] ?? 'bg-neutral-100 text-neutral-600'}`}>
                        {u.role.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                        {u.status}
                      </span>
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
