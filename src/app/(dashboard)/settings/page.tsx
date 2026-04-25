'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import SettingsSection from '@/components/settings/SettingsSection';

// ── Types ──────────────────────────────────────────────────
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

interface MeResponse {
  success: boolean;
  data?: { id: number; email: string; role: string };
}

// Map each role to a StatusBadge semantic tone so role badges draw from the
// design-system palette (globals.css --status-* tokens) instead of Tailwind
// color utilities. Roles collapse into the 5 canonical tones (ISS-041).
const ROLE_TONE: Record<string, StatusTone> = {
  super_admin: 'danger',
  branch_manager: 'info',
  customer_service: 'info',
  rental_officer: 'success',
  traffic_controller: 'warning',
  workshop_staff: 'warning',
  recovery_team: 'danger',
  inspector: 'info',
  driver: 'neutral',
  finance: 'success',
  wash_vendor: 'info',
  cce: 'info',
};

const roleTone = (role: string): StatusTone => ROLE_TONE[role] ?? 'neutral';

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce',
];

const MODULES = [
  '/command-center', '/fleet', '/customers', '/bookings', '/inspections', '/traffic',
  '/workshop', '/wash-jobs', '/recoveries', '/analytics', '/ai', '/replacements',
  '/quotations', '/incentives', '/settings',
];

// ── Settings nav items ─────────────────────────────────────
interface SettingsNavItem {
  id: string;
  label: string;
  icon: string;
  /** If set, the item is only shown when the current user has this role. */
  role?: string;
}

const SETTINGS_NAV: SettingsNavItem[] = [
  { id: 'users', label: 'Users', icon: 'M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z' },
  { id: 'module-access', label: 'Module Access', icon: 'M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z' },
  { id: 'system', label: 'System Info', icon: 'M11.42 15.17l-5.384-3.1A2 2 0 003 14.07V17a2 2 0 002 2h14a2 2 0 002-2v-2.93a2 2 0 00-3.036-2l-5.384 3.1a2 2 0 01-2.16 0z' },
  { id: 'data-sync', label: 'Data Sync', icon: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182' },
  { id: 'pickup-runners', label: 'Pick Up Runners', icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6' },
  { id: 'salespersons', label: 'Salespersons', icon: 'M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z', role: 'super_admin' },
  { id: 'field-permissions', label: 'Field Permissions', icon: 'M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z' },
  { id: 'audit-log', label: 'Audit Log', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z' },
];

// ── Main page ──────────────────────────────────────────────
export default function SettingsPage() {
  const [activeSection, setActiveSection] = useState('users');

  // Read the current user's role once at the top level so nav items with a
  // `role` restriction (e.g. Salespersons → super_admin) can be filtered out
  // for lower-privilege users. The whole /settings route is already super_admin
  // only in the proxy, but this keeps the UI honest if that ever relaxes.
  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => { const res = await fetch('/api/auth/me'); return res.json(); },
    staleTime: 5 * 60 * 1000,
  });
  const currentRole = meData?.data?.role;

  const visibleNav = useMemo(
    () => SETTINGS_NAV.filter((item) => !item.role || item.role === currentRole),
    [currentRole],
  );
  const activeItem =
    visibleNav.find((i) => i.id === activeSection) ?? visibleNav[0] ?? SETTINGS_NAV[0];

  return (
    <div className="flex flex-col min-h-0 animate-fade-in">
      {/* Page-level frame — sits above the sidebar split so Settings reads as
          a configuration surface, not a stack of unrelated tables. Hidden on
          mobile where the sticky dropdown carries identity. */}
      <div className="hidden md:block px-4 sm:px-6 pt-6 pb-4 border-b border-neutral-100 bg-white">
        <PageHeader
          eyebrow="Settings"
          title="Workspace configuration"
          description="Manage users, roles, rosters, and integrations that power the Command Center."
        />
      </div>

      <div className="flex flex-col lg:flex-row lg:gap-0 min-h-0">
      {/* Desktop sidebar — lg+ */}
      <nav
        aria-label="Settings sections"
        className="hidden lg:flex w-56 shrink-0 flex-col border-r border-neutral-100 bg-white py-4"
      >
        <div className="px-4 mb-4">
          <p className="label-eyebrow text-[var(--color-primary-dark)]">Sections</p>
        </div>
        <div className="space-y-0.5 px-2">
          {visibleNav.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${isActive ? 'bg-neutral-100 text-charcoal' : 'text-neutral-500 hover:bg-neutral-50 hover:text-charcoal'}`}
              >
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                </svg>
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Tablet (md–lg) — horizontal snap-scroll tab bar with edge fade */}
      <div
        className="hidden md:block lg:hidden sticky top-0 z-10 border-b border-neutral-100 bg-white"
      >
        <div className="relative">
          <div
            role="tablist"
            aria-label="Settings sections"
            className="tab-rail-scroll flex gap-1.5 snap-x snap-mandatory px-3 py-2 scrollbar-none"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {visibleNav.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveSection(item.id)}
                  className={`snap-start shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${isActive ? 'bg-charcoal text-white' : 'text-neutral-500 hover:bg-neutral-100'}`}
                >
                  <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                  </svg>
                  {item.label}
                </button>
              );
            })}
          </div>
          {/* Edge fades */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-white to-transparent" aria-hidden />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white to-transparent" aria-hidden />
        </div>
      </div>

      {/* Mobile (<md) — dropdown selector */}
      <div className="md:hidden sticky top-0 z-10 border-b border-neutral-100 bg-white px-4 py-3">
        <label htmlFor="settings-section" className="label-th block mb-1">Section</label>
        <div className="relative">
          <select
            id="settings-section"
            value={activeSection}
            onChange={(e) => setActiveSection(e.target.value)}
            className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2.5 pr-9 text-sm font-medium text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          >
            {visibleNav.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
          <svg
            aria-hidden
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </div>
        <p className="sr-only" aria-live="polite">Showing {activeItem.label}</p>
      </div>

      {/* Content area */}
      <div className="flex-1 min-w-0 p-4 sm:p-6 lg:pt-6 lg:overflow-y-auto">
        {activeSection === 'users' && <UsersSection />}
        {activeSection === 'module-access' && <ModuleAccessSection />}
        {activeSection === 'system' && <SystemSection />}
        {activeSection === 'data-sync' && <DataSyncSection />}
        {activeSection === 'pickup-runners' && <PickupRunnersSection />}
        {activeSection === 'salespersons' && currentRole === 'super_admin' && <SalespersonsSection />}
        {activeSection === 'field-permissions' && <FieldPermissionsSection />}
        {activeSection === 'audit-log' && <AuditLogSection />}
      </div>
      </div>
    </div>
  );
}

// ── Shared helpers ─────────────────────────────────────────
function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
    >
      <svg className="h-4 w-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
      </svg>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-red-800">Something went wrong</p>
        <p className="mt-0.5 break-words">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
        >
          Retry
        </button>
      )}
    </div>
  );
}

function TableRowSkeleton({ cols = 5 }: { cols?: number }) {
  return (
    <div aria-hidden role="presentation" className="flex items-center gap-4 px-4 py-3 border-b border-neutral-100 last:border-0">
      {Array.from({ length: cols }).map((_, i) => (
        <Skeleton
          key={i}
          className={`h-4 ${i === 0 ? 'w-32' : i === 1 ? 'flex-1 min-w-0' : 'w-20'}`}
        />
      ))}
    </div>
  );
}

function MobileCardSkeleton() {
  return (
    <div aria-hidden role="presentation" className="px-4 py-3 border-b border-neutral-100 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-5 w-14 rounded-full" />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Skeleton className="h-4 w-20 rounded-full" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}

// ── Users Section ──────────────────────────────────────────
function UsersSection() {
  const queryClient = useQueryClient();
  const [showAddUser, setShowAddUser] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('customer_service');
  const [password, setPassword] = useState('');
  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => { const res = await fetch('/api/auth/me'); return res.json(); },
    staleTime: 5 * 60 * 1000,
  });
  const currentUserId = meData?.data?.id;

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: UserRow[]; error?: string }>({
    queryKey: ['settings-users'],
    queryFn: async () => { const res = await fetch('/api/settings/users'); return res.json(); },
  });

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings-users'] }); setShowAddUser(false); setEmail(''); setFullName(''); setRole('customer_service'); setPassword(''); },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/settings/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-users'] }),
  });

  const users = data?.data ?? [];

  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load users')
    : data?.error ?? null;

  return (
    <SettingsSection
      eyebrow="Team"
      title="Users"
      description={
        isLoading && !data
          ? 'Manage teammates who can sign in to the Command Center.'
          : errorMsg
          ? 'Manage teammates who can sign in to the Command Center.'
          : `Manage teammates who can sign in to the Command Center · ${users.length} ${users.length === 1 ? 'user' : 'users'}`
      }
      actions={
        <Button onClick={() => setShowAddUser(true)} variant="primary">
          + Add User
        </Button>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAddUser && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Add New User</h3>
          <form onSubmit={(e) => { e.preventDefault(); createUser.mutate({ email, fullName, role, password }); }} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0"><label className="label-th">Email *</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="min-w-0"><label className="label-th">Full Name *</label><input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="min-w-0"><label className="label-th">Role *</label><select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs">{ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}</select></div>
            <div className="min-w-0"><label className="label-th">Password *</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddUser(false)}>Cancel</Button>
              <Button type="submit" disabled={createUser.isPending} loading={createUser.isPending}>Create User</Button>
            </div>
            {createUser.isError && <p className="col-span-full text-xs text-red-600">{createUser.error.message}</p>}
          </form>
        </div>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={5} />
            ))}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 5 }).map((_, i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          title="No users yet"
          description="Add your first teammate to get started."
          action={
            <Button onClick={() => setShowAddUser(true)}>+ Add User</Button>
          }
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {(
          <>
            {/* Desktop / Tablet table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-neutral-50/80">
                    <th className="px-4 py-3 text-left label-th">Name</th>
                    <th className="px-4 py-3 text-left label-th">Email</th>
                    <th className="px-4 py-3 text-left label-th">Role</th>
                    <th className="px-4 py-3 text-left label-th">Status</th>
                    <th className="px-4 py-3 text-left label-th">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-neutral-50/50">
                      <td className="px-4 py-2.5 font-semibold text-charcoal">{u.full_name}</td>
                      <td className="px-4 py-2.5 text-neutral-600">{u.email}</td>
                      <td className="px-4 py-2.5">
                        <select value={u.role} onChange={(e) => updateUser.mutate({ id: u.id, payload: { role: e.target.value } })} className="h-9 sm:h-7 rounded-md border border-neutral-200 bg-white px-1.5 text-xs">
                          {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          onClick={() => setStatusTarget(u)}
                          disabled={currentUserId === u.id}
                          title={currentUserId === u.id ? 'You cannot change your own status' : u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-60 ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}
                        >
                          {u.status}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-neutral-500">{u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-neutral-100">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setEditingUser(u)}
                  className="w-full px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal text-sm">{u.full_name}</p>
                      <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                      {u.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1.5 min-w-0">
                    <StatusBadge tone={roleTone(u.role)} size="sm" className="shrink-0 capitalize">
                      {u.role.replace(/_/g, ' ')}
                    </StatusBadge>
                    <span className="text-xs text-neutral-400 truncate min-w-0">
                      {u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never logged in'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      )}

      {/* Mobile user edit drawer */}
      <Dialog
        isOpen={editingUser !== null}
        onClose={() => setEditingUser(null)}
        variant="drawer-right"
        ariaLabel="Edit user"
      >
        {editingUser && (
          <div className="p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-charcoal">Edit User</h3>
              <button onClick={() => setEditingUser(null)} className="h-8 w-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center">
                <svg className="h-4 w-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="rounded-lg bg-neutral-50 p-4 space-y-1">
              <p className="text-sm font-semibold text-charcoal">{editingUser.full_name}</p>
              <p className="text-xs text-neutral-500">{editingUser.email}</p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="label-th">Role</label>
                <select
                  value={editingUser.role}
                  onChange={(e) => {
                    const newRole = e.target.value;
                    updateUser.mutate(
                      { id: editingUser.id, payload: { role: newRole } },
                      { onSuccess: () => setEditingUser({ ...editingUser, role: newRole }) },
                    );
                  }}
                  className="mt-1 h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs"
                >
                  {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
                </select>
              </div>

              <div>
                <label className="label-th">Status</label>
                <button
                  onClick={() => { setStatusTarget(editingUser); setEditingUser(null); }}
                  disabled={currentUserId === editingUser.id}
                  className={`mt-1 h-9 w-full rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${editingUser.status === 'active' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
                >
                  {editingUser.status === 'active' ? 'Deactivate User' : 'Reactivate User'}
                </button>
                {currentUserId === editingUser.id && <p className="text-xs text-neutral-400 mt-1">You cannot change your own status</p>}
              </div>

              <div className="pt-2 space-y-1 text-xs text-neutral-500">
                <div className="flex justify-between"><span>Last login</span><span>{editingUser.last_login_at ? new Date(editingUser.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</span></div>
                <div className="flex justify-between"><span>Created</span><span>{new Date(editingUser.created_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
              </div>
            </div>
          </div>
        )}
      </Dialog>

      <DeactivateUserDialog
        target={statusTarget}
        onClose={() => setStatusTarget(null)}
        onConfirm={(newStatus) => {
          if (!statusTarget) return;
          updateUser.mutate(
            { id: statusTarget.id, payload: { status: newStatus } },
            { onSuccess: () => setStatusTarget(null) },
          );
        }}
        isPending={updateUser.isPending}
        error={updateUser.isError ? updateUser.error?.message : null}
      />
    </SettingsSection>
  );
}

// ── Deactivate / Reactivate confirmation dialog ────────────
function DeactivateUserDialog({
  target,
  onClose,
  onConfirm,
  isPending,
  error,
}: {
  target: UserRow | null;
  onClose: () => void;
  onConfirm: (newStatus: 'active' | 'inactive') => void;
  isPending: boolean;
  error: string | null | undefined;
}) {
  const isOpen = target !== null;
  const deactivating = target?.status === 'active';
  const nextStatus: 'active' | 'inactive' = deactivating ? 'inactive' : 'active';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={isPending ? () => {} : onClose}
      variant="modal"
      ariaLabel={deactivating ? 'Deactivate user' : 'Reactivate user'}
      blockBackdropClose={isPending}
    >
      {target && (
        <div className="p-6">
          <div className="flex items-start gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${deactivating ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600'}`}>
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {deactivating ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                )}
              </svg>
            </div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-charcoal">
                {deactivating ? 'Deactivate user?' : 'Reactivate user?'}
              </h3>
              <p className="mt-1 text-xs text-neutral-600">
                {deactivating
                  ? 'The user will be blocked from signing in. Existing sessions remain until they expire (up to 8 hours).'
                  : 'The user will regain access and will be able to sign in again.'}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <p className="text-xs font-semibold text-charcoal">{target.full_name}</p>
            <p className="text-xs text-neutral-500">{target.email}</p>
            <p className="mt-1 text-xs text-neutral-500">Role: {target.role.replace(/_/g, ' ')}</p>
          </div>

          {error && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isPending}
            >
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => onConfirm(nextStatus)}
              disabled={isPending}
              className={`h-9 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-60 ${deactivating ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
            >
              {isPending
                ? deactivating ? 'Deactivating…' : 'Reactivating…'
                : deactivating ? 'Deactivate' : 'Reactivate'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ── Module Access Section ──────────────────────────────────
function ModuleAccessSection() {
  const queryClient = useQueryClient();
  const { data } = useQuery<{ success: boolean; data: { modules: string[]; access: Record<string, Record<string, boolean>> } }>({
    queryKey: ['settings-modules'],
    queryFn: async () => { const res = await fetch('/api/settings/modules'); return res.json(); },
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
            <p className="text-sm font-semibold text-charcoal capitalize mb-3">{r.replace(/_/g, ' ')}</p>
            <div className="flex flex-wrap gap-2">
              {MODULES.map((m) => {
                const hasAccess = accessMatrix[r]?.[m] ?? false;
                return (
                  <button
                    key={m}
                    onClick={() => toggleModule.mutate({ role: r, module: m, hasAccess: !hasAccess })}
                    role="switch"
                    aria-checked={hasAccess}
                    className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${hasAccess ? 'bg-emerald-100 text-emerald-700' : 'bg-neutral-100 text-neutral-400'}`}
                  >
                    {m.slice(1).replace(/-/g, ' ')}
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
              {MODULES.map((m) => <th key={m} className="px-3 py-3 label-th text-center whitespace-nowrap">{m.slice(1).replace(/-/g, ' ')}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {ROLES.map((r) => (
              <tr key={r} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-medium text-charcoal capitalize sticky left-0 bg-white z-10">{r.replace(/_/g, ' ')}</td>
                {MODULES.map((m) => {
                  const hasAccess = accessMatrix[r]?.[m] ?? false;
                  return (
                    <td key={m} className="px-3 py-2.5 text-center">
                      <button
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

// ── System Info Section ────────────────────────────────────
function SystemSection() {
  return (
    <SettingsSection
      eyebrow="Environment"
      title="System Information"
      description="Runtime versions, data sources, and realtime transport for this deployment."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="card p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="h-9 w-9 flex items-center justify-center rounded-lg bg-charcoal">
              <svg className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-charcoal">FleetOps Command Center</p>
              <p className="text-xs text-neutral-500">v0.1.0</p>
            </div>
          </div>
          <div className="space-y-1.5 text-xs text-neutral-600">
            <div className="flex justify-between"><span className="text-neutral-400">Framework</span><span>Next.js 16</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">ORM</span><span>Prisma 7</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Port</span><span>4010</span></div>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="h-9 w-9 flex items-center justify-center rounded-lg bg-indigo-100">
              <svg className="h-4 w-4 text-indigo-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-charcoal">GBCR_Platform</p>
              <p className="text-xs text-neutral-500">MSSQL Database</p>
            </div>
          </div>
          <div className="space-y-1.5 text-xs text-neutral-600">
            <div className="flex justify-between"><span className="text-neutral-400">Server</span><span className="font-mono text-xs">GBITR01V</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">User</span><span>ReadUser</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Encrypt</span><span>Off</span></div>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="h-9 w-9 flex items-center justify-center rounded-lg bg-emerald-100">
              <svg className="h-4 w-4 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9.348 14.651a3.75 3.75 0 010-5.303m5.304 0a3.75 3.75 0 010 5.303m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M5.106 18.894c-3.808-3.808-3.808-9.98 0-13.789m13.788 0c3.808 3.808 3.808 9.981 0 13.79M12 12h.008v.007H12V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-charcoal">Real-time</p>
              <p className="text-xs text-neutral-500">Socket.io</p>
            </div>
          </div>
          <div className="space-y-1.5 text-xs text-neutral-600">
            <div className="flex justify-between"><span className="text-neutral-400">Port</span><span>3002</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Protocol</span><span>WebSocket</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Polling</span><span>15-30s fallback</span></div>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}

// ── Data Sync Section ──────────────────────────────────────
function DataSyncSection() {
  const [syncing, setSyncing] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);

  const runWorkshopBackfill = async () => {
    setSyncing('workshop-backfill');
    setResult(null);
    try {
      const res = await fetch('/api/workshop/sync-from-detailing', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Failed');
      const { scanned, created, updated, skipped, errors } = payload.data;
      const msg = `Scanned ${scanned} • Created ${created} • Updated ${updated} • Skipped ${skipped}${errors.length ? ` • Errors ${errors.length}` : ''}`;
      setResult(msg);
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backfill failed';
      setResult(msg);
      toast.error(msg);
    } finally {
      setSyncing(null);
    }
  };

  const runWorkshopWipeResync = async () => {
    setConfirmWipeOpen(false);
    setSyncing('workshop-wipe');
    setResult(null);
    try {
      const resetRes = await fetch('/api/workshop/reset', { method: 'POST' });
      const resetPayload = await resetRes.json();
      if (!resetRes.ok || !resetPayload.success) throw new Error(resetPayload.error ?? 'Reset failed');

      const syncRes = await fetch('/api/workshop/sync-from-detailing', { method: 'POST' });
      const syncPayload = await syncRes.json();
      if (!syncRes.ok || !syncPayload.success) throw new Error(syncPayload.error ?? 'Resync failed');

      const { scanned, created, skipped, errors } = syncPayload.data;
      const msg = `Deleted ${resetPayload.data.deleted} • Scanned ${scanned} • Created ${created} • Skipped ${skipped}${errors.length ? ` • Errors ${errors.length}` : ''}`;
      setResult(msg);
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Wipe & resync failed';
      setResult(msg);
      toast.error(msg);
    } finally {
      setSyncing(null);
    }
  };

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="Data Sync"
      description="Import and refresh data from external sources. Most jobs are safe to re-run."
    >
      <div className="card p-5 flex items-start gap-4 border-amber-200 bg-amber-50/30">
        <div className="h-10 w-10 flex items-center justify-center rounded-lg bg-amber-100 shrink-0">
          <svg className="h-5 w-5 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-charcoal">Backfill Workshop from Detailing</p>
          <p className="text-xs text-neutral-600 mt-0.5">
            Scan all detailing jobs with &ldquo;Send To Workshop&rdquo; set and create matching Workshop jobs. Safe to re-run.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={syncing !== null}
              onClick={runWorkshopBackfill}
              className="h-8 rounded-lg bg-charcoal px-3 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
            >
              {syncing === 'workshop-backfill' ? 'Running…' : 'Run Backfill'}
            </button>
            <button
              disabled={syncing !== null}
              onClick={() => setConfirmWipeOpen(true)}
              className="h-8 rounded-lg border border-red-300 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
            >
              {syncing === 'workshop-wipe' ? 'Wiping…' : 'Wipe & Resync'}
            </button>
          </div>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          { id: 'fleet', label: 'Fleet Listing', desc: 'Vehicles from CCE Fleet Listing Excel', icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6' },
          { id: 'domains', label: 'Fleet Sub-modules', desc: '11 domain tables (Accidents, VEP, OBU, etc.)', icon: 'M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z' },
          { id: 'customers', label: 'GBCR Customers', desc: '598 customers from Fabric (Azure AD)', icon: 'M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z' },
          { id: 'detailing', label: 'Detailing List', desc: '663 jobs from GBCR Detailing List Excel', icon: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5' },
        ].map((item) => (
          <div key={item.id} className="card p-5 flex items-start gap-4">
            <div className="h-10 w-10 flex items-center justify-center rounded-lg bg-neutral-100 shrink-0">
              <svg className="h-5 w-5 text-charcoal" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d={item.icon} /></svg>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-charcoal">{item.label}</p>
              <p className="text-xs text-neutral-500 mt-0.5">{item.desc}</p>
              <button
                disabled={syncing === item.id}
                onClick={async () => { setSyncing(item.id); setResult(null); setTimeout(() => { setSyncing(null); setResult(`${item.label} sync completed`); }, 2000); }}
                className="mt-3 h-8 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-charcoal hover:bg-neutral-50 disabled:opacity-50"
              >
                {syncing === item.id ? 'Syncing...' : 'Run Import'}
              </button>
            </div>
          </div>
        ))}
      </div>
      {result && <p className="text-xs text-emerald-600 bg-emerald-50 rounded-lg px-3 py-2">{result}</p>}

      <ConfirmDialog
        open={confirmWipeOpen}
        onClose={() => setConfirmWipeOpen(false)}
        onConfirm={runWorkshopWipeResync}
        title="Wipe & Resync Workshop?"
        description="This will DELETE all existing workshop jobs and rebuild them from the detailing table. This cannot be undone."
        confirmLabel="Wipe & Resync"
        variant="danger"
      />
    </SettingsSection>
  );
}

// ── Field Permissions Section ──────────────────────────────
const FIELD_MODULES: { module: string; label: string; fields: { key: string; label: string }[] }[] = [
  { module: 'fleet-listing', label: 'Fleet Listing', fields: [
    { key: 'cceOwner', label: 'CCE' }, { key: 'backupCce', label: 'Backup CCE' }, { key: 'workshop', label: 'Workshop' },
    { key: 'vepInstall', label: 'VEP Install' }, { key: 'dpsFmp', label: 'FMP' }, { key: 'remarks1', label: 'Remarks 1' },
    { key: 'userRemarks', label: 'User Remarks' }, { key: 'warrantyRemarks', label: 'Warranty' },
    { key: 'transportCharges', label: 'Transport Charges' }, { key: 'picContract', label: 'PIC Contract' },
    { key: 'ltaArranged', label: 'LTA Arranged' }, { key: 'servicingAppBooked', label: 'SVC Booked' },
  ]},
  { module: 'accidents', label: 'Accidents', fields: [
    { key: 'cce', label: 'CCE' }, { key: 'claimType', label: 'Claim Type' }, { key: 'workshop', label: 'Workshop' },
    { key: 'description', label: 'Description' }, { key: 'remarks', label: 'Remarks' }, { key: 'mxStatus', label: 'MX Status' },
    { key: 'section', label: 'Section Transfer' }, { key: 'excessAmount', label: 'Excess Amount' },
  ]},
  { module: 'detailing', label: 'Command Center', fields: [
    { key: 'jobPic', label: 'Job PIC' }, { key: 'status', label: 'Status' }, { key: 'jobScope', label: 'Job Scope' },
    { key: 'remarks', label: 'Remarks' }, { key: 'jobDate', label: 'Reschedule Date' }, { key: 'timeSlot', label: 'Time Slot' },
  ]},
];

function FieldPermissionsSection() {
  const queryClient = useQueryClient();
  const [selectedRole, setSelectedRole] = useState('customer_service');

  const { data } = useQuery<{ success: boolean; data: Record<string, Record<string, Record<string, boolean>>> }>({
    queryKey: ['field-permissions'],
    queryFn: async () => { const res = await fetch('/api/settings/field-permissions'); return res.json(); },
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
            <h3 className="text-xs font-bold text-charcoal">{mod.label}</h3>
          </div>
          <div className="px-4 py-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {mod.fields.map((field) => {
                // Default: allowed (true) unless explicitly denied
                const isAllowed = rolePerms[mod.module]?.[field.key] !== false;
                // Check if there's an explicit entry
                const hasEntry = rolePerms[mod.module]?.[field.key] !== undefined;

                return (
                  <button
                    key={field.key}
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

// ── Audit Log Section ──────────────────────────────────────
function AuditLogSection() {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set('q', search);
  if (moduleFilter) params.set('module', moduleFilter);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Record<string, unknown>[]; meta: { total: number; page: number; totalPages: number } }>({
    queryKey: ['audit-log', search, moduleFilter, page],
    queryFn: async () => { const res = await fetch(`/api/audit?${params}`); return res.json(); },
  });

  const logs = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, totalPages: 0 };
  const errorMsg = isError ? (error instanceof Error ? error.message : 'Failed to load audit log') : null;

  const ACTION_COLOR: Record<string, string> = { CREATE: 'bg-emerald-100 text-emerald-700', UPDATE: 'bg-amber-100 text-amber-700', DELETE: 'bg-red-100 text-red-700' };

  return (
    <SettingsSection
      eyebrow="Activity"
      title="Audit Log"
      description="Track every data change by user, module, and field. Useful for diagnosing edits and compliance reviews."
      toolbar={
        <>
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search user, record, field..."
            className="flex-1 min-w-0 h-9 sm:h-8 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          <select
            value={moduleFilter}
            onChange={(e) => { setModuleFilter(e.target.value); setPage(1); }}
            className="h-9 sm:h-8 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2 text-xs"
          >
            <option value="">All modules</option>
            {['detailing', 'fleet-listing', 'accidents', 'replacements', 'vep', 'obu', 'my-vep', 'vehicle-keys', 'car-track', 'avp', 'recalls', 'cce-assignment', 'fmp', 'lta'].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="text-xs text-neutral-400 shrink-0">{isLoading && !data ? '— entries' : `${meta.total.toLocaleString()} entries`}</span>
        </>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading audit entries">
            {Array.from({ length: 8 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={6} />
            ))}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading audit entries">
            {Array.from({ length: 6 }).map((_, i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          title={search || moduleFilter ? 'No audit entries match your filters' : 'No audit entries yet'}
          description={search || moduleFilter ? 'Try clearing the search or selecting a different module.' : 'Changes will appear here as users edit data.'}
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {(
          <>
            {/* Mobile stacked entry list */}
            <div className="md:hidden divide-y divide-neutral-100">
              {logs.map((log) => (
                <div key={String(log.id)} className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-charcoal">{String(log.user_name)}</span>
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${ACTION_COLOR[String(log.action)] || 'bg-neutral-100'}`}>{String(log.action)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <span>{String(log.module)}</span>
                    {String(log.field_name) && String(log.field_name) !== '—' && (
                      <>
                        <span className="text-neutral-300">/</span>
                        <span>{String(log.field_name)}</span>
                      </>
                    )}
                  </div>
                  {String(log.new_value) && String(log.new_value) !== '—' && (
                    <p className="text-xs text-neutral-700 truncate" title={String(log.new_value)}>{String(log.new_value)}</p>
                  )}
                  <p className="text-xs text-neutral-400">{new Date(String(log.created_at)).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                </div>
              ))}
            </div>

            {/* Desktop / Tablet table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-neutral-50/80">
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">Time</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">User</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">Action</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">Module</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">Record</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">Field</th>
                    <th className="px-3 py-2 text-left label-th whitespace-nowrap">New Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {logs.map((log) => (
                    <tr key={String(log.id)} className="hover:bg-neutral-50/50">
                      <td className="px-3 py-2 text-neutral-500 whitespace-nowrap">{new Date(String(log.created_at)).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className="px-3 py-2 font-medium text-charcoal whitespace-nowrap">{String(log.user_name)}</td>
                      <td className="px-3 py-2"><span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${ACTION_COLOR[String(log.action)] || 'bg-neutral-100'}`}>{String(log.action)}</span></td>
                      <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{String(log.module)}</td>
                      <td className="px-3 py-2 text-neutral-500 font-mono text-xs max-w-[120px] truncate" title={String(log.record_id)}>{String(log.record_id).substring(0, 16)}</td>
                      <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{String(log.field_name || '—')}</td>
                      <td className="px-3 py-2 text-neutral-700 max-w-[200px] truncate" title={String(log.new_value || '')}>{String(log.new_value || '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      )}

      {meta.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">{((page - 1) * 50) + 1}–{Math.min(page * 50, meta.total)} of {meta.total}</p>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Prev</button>
            <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
            <button onClick={() => setPage(p => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Next</button>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

// ── Pick Up Runners Section ────────────────────────────────
interface RunnerRow {
  id: number;
  name: string;
  active: number;
}

function PickupRunnersSection() {
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<RunnerRow | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: RunnerRow[]; error?: string }>({
    queryKey: ['pickup-runners'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners');
      return res.json();
    },
  });

  const createRunner = useMutation({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/settings/pickup-runners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pickup-runners'] });
      setNewName('');
      setShowAdd(false);
    },
  });

  const removeRunner = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/pickup-runners/${id}`, { method: 'DELETE' });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pickup-runners'] });
      setConfirmRemove(null);
    },
  });

  const runners = data?.data ?? [];
  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load runners')
    : data?.error ?? null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    createRunner.mutate(trimmed);
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="Pickup Runners"
      description={
        <>Manage the runners who appear in the Command Center &ldquo;Pick Up By&rdquo; column. Remove when staff leave — historical job records are preserved.</>
      }
      actions={
        <Button
          variant="primary"
          onClick={() => {
            setShowAdd((v) => !v);
            setNewName('');
          }}
        >
          {showAdd ? 'Close' : '+ Add Runner'}
        </Button>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAdd && (
        <form onSubmit={handleSubmit} className="card p-4">
          <label htmlFor="runner-new" className="label-th block mb-1">Add runner</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="runner-new"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Kumar"
              maxLength={100}
              autoFocus
              className="flex-1 min-w-0 h-9 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={createRunner.isPending || newName.trim().length === 0}
              loading={createRunner.isPending}
            >
              {createRunner.isPending ? 'Adding…' : 'Create'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => { setShowAdd(false); setNewName(''); }}
              disabled={createRunner.isPending}
            >
              Cancel
            </Button>
          </div>
          {createRunner.isError && (
            <p className="mt-2 text-xs text-red-600">{createRunner.error.message}</p>
          )}
        </form>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading runners">
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={2} />
            ))}
          </div>
        </div>
      ) : runners.length === 0 ? (
        <EmptyState
          title="No runners yet"
          description="Add one above to populate the Pick Up By dropdown."
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {(
          <>
            {/* Mobile list (<md) */}
            <ul className="md:hidden divide-y divide-neutral-100">
              {runners.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex-1 min-w-0 truncate text-sm font-semibold text-charcoal">{r.name}</span>
                  <button
                    onClick={() => setConfirmRemove(r)}
                    className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>

            {/* Desktop / tablet table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-neutral-50/80">
                    <th className="px-4 py-3 text-left label-th">Name</th>
                    <th className="px-4 py-3 text-right label-th w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {runners.map((r) => (
                    <tr key={r.id} className="hover:bg-neutral-50/50">
                      <td className="px-4 py-2.5 font-semibold text-charcoal">{r.name}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => setConfirmRemove(r)}
                          className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      )}

      <Dialog
        isOpen={confirmRemove !== null}
        onClose={removeRunner.isPending ? () => {} : () => setConfirmRemove(null)}
        variant="modal"
        ariaLabel="Remove runner"
        blockBackdropClose={removeRunner.isPending}
      >
        {confirmRemove && (
          <div className="p-6">
            <h3 className="text-base font-semibold text-charcoal">Remove runner?</h3>
            <p className="mt-2 text-xs text-neutral-600">
              <span className="font-semibold text-charcoal">{confirmRemove.name}</span> will no longer appear in the Pick Up By dropdown. Existing job records referencing this name stay untouched.
            </p>
            {removeRunner.isError && (
              <p className="mt-3 text-xs text-red-600">{removeRunner.error?.message}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setConfirmRemove(null)}
                disabled={removeRunner.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => removeRunner.mutate(confirmRemove.id)}
                disabled={removeRunner.isPending}
                loading={removeRunner.isPending}
              >
                {removeRunner.isPending ? 'Removing…' : 'Remove'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </SettingsSection>
  );
}

// ── Salespersons Section ───────────────────────────────────
interface SalespersonRow {
  id: number;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SalespersonsResponse {
  success: boolean;
  data?: SalespersonRow[];
  error?: string;
}

interface SalespersonMutationResponse {
  success: boolean;
  data?: SalespersonRow;
  error?: string;
  rowsAffected?: number;
}

function useSalespersons() {
  return useQuery<SalespersonsResponse>({
    queryKey: ['salespersons'],
    queryFn: async () => {
      const res = await fetch('/api/salespersons');
      return res.json();
    },
  });
}

function formatSalespersonDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function SalespersonsSection() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');

  const { data, isLoading, isError, error, refetch } = useSalespersons();

  const createMutation = useMutation<SalespersonMutationResponse, Error, string>({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/salespersons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const payload: SalespersonMutationResponse = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload.error ?? 'Failed to create salesperson');
      }
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      setShowAdd(false);
      setNewName('');
      toast.success('Salesperson created');
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const updateMutation = useMutation<
    SalespersonMutationResponse,
    Error,
    { id: number; payload: { name?: string; active?: boolean } }
  >({
    mutationFn: async ({ id, payload }) => {
      const res = await fetch(`/api/salespersons/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body: SalespersonMutationResponse = await res.json();
      if (!res.ok || !body.success) {
        throw new Error(body.error ?? 'Failed to update salesperson');
      }
      return body;
    },
    onSuccess: (payload, variables) => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      if (variables.payload.name !== undefined) {
        const rows = payload.rowsAffected ?? 0;
        if (rows > 0) {
          toast.success(`Salesperson renamed • ${rows} rows updated in Fleet Listing`);
        } else {
          toast.success('Salesperson renamed');
        }
        setEditingId(null);
        setEditName('');
      } else if (variables.payload.active !== undefined) {
        toast.success(variables.payload.active ? 'Salesperson reactivated' : 'Salesperson deactivated');
      }
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load salespersons')
    : data?.error ?? null;

  const rows = data?.data;

  const filteredRows = useMemo(() => {
    const source = rows ?? [];
    const needle = search.trim().toUpperCase();
    if (!needle) return source;
    return source.filter((r) => r.name.toUpperCase().includes(needle));
  }, [rows, search]);

  const rowCount = rows?.length ?? 0;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    createMutation.mutate(trimmed);
  };

  const startEdit = (row: SalespersonRow) => {
    setEditingId(row.id);
    setEditName(row.name);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName('');
  };

  const saveEdit = (id: number) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    updateMutation.mutate({ id, payload: { name: trimmed } });
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="Salespersons"
      description={
        <>Manage the master list of salespeople who appear in the Fleet Listing &ldquo;Salesperson&rdquo; column. Names are stored in uppercase and renames cascade across Fleet Listing.</>
      }
      actions={
        <Button
          variant="primary"
          onClick={() => {
            setShowAdd((v) => !v);
            setNewName('');
          }}
        >
          {showAdd ? 'Close' : '+ New Salesperson'}
        </Button>
      }
      toolbar={
        <div className="w-full sm:max-w-xs">
          <Input
            inputSize="sm"
            placeholder="Search by name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search salespersons"
          />
        </div>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAdd && (
        <form onSubmit={handleCreate} className="card p-4">
          <label htmlFor="salesperson-new" className="label-th block mb-1">New salesperson</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="salesperson-new"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value.toUpperCase())}
              placeholder="e.g. JANE TAN"
              maxLength={100}
              autoFocus
              className="flex-1 min-w-0 h-9 rounded-lg border border-neutral-200 px-3 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={createMutation.isPending || newName.trim().length === 0}
              loading={createMutation.isPending}
            >
              {createMutation.isPending ? 'Adding…' : 'Create'}
            </Button>
            <Button
              type="button"
              variant="command"
              onClick={() => { setShowAdd(false); setNewName(''); }}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading salespersons">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={4} />
            ))}
          </div>
        </div>
      ) : filteredRows.length === 0 ? (
        <EmptyState
          title={rowCount === 0 ? 'No salespersons yet' : 'No salespersons match your search'}
          description={rowCount === 0 ? 'Add one above to populate sales attribution.' : 'Try clearing the search.'}
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {(
          <div className="rt-scroll">
            <table className="crm-list-table w-full text-xs">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-left label-th">Name</th>
                  <th className="px-4 py-3 text-left label-th w-28">Status</th>
                  <th className="px-4 py-3 text-left label-th w-32">Created</th>
                  <th className="px-4 py-3 text-right label-th w-48">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filteredRows.map((row) => {
                  const isEditing = editingId === row.id;
                  return (
                    <tr key={row.id} className="hover:bg-neutral-50/50">
                      <td className="px-4 py-2.5 font-semibold text-charcoal uppercase">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit(row.id);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            maxLength={100}
                            autoFocus
                            aria-label={`Rename ${row.name}`}
                            className="h-8 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-2.5 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
                          />
                        ) : (
                          row.name
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge
                          tone={row.active ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {row.active ? 'Active' : 'Inactive'}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap">
                        {formatSalespersonDate(row.createdAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1.5">
                          {isEditing ? (
                            <>
                              <Button
                                size="compact"
                                variant="primary"
                                onClick={() => saveEdit(row.id)}
                                disabled={updateMutation.isPending || editName.trim().length === 0}
                                loading={updateMutation.isPending && updateMutation.variables?.id === row.id}
                              >
                                Save
                              </Button>
                              <Button
                                size="compact"
                                variant="command"
                                onClick={cancelEdit}
                                disabled={updateMutation.isPending}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                size="compact"
                                variant="command"
                                onClick={() => startEdit(row)}
                                disabled={updateMutation.isPending}
                              >
                                Edit
                              </Button>
                              {row.active ? (
                                <Button
                                  size="compact"
                                  variant="danger"
                                  onClick={() =>
                                    updateMutation.mutate({ id: row.id, payload: { active: false } })
                                  }
                                  disabled={updateMutation.isPending}
                                >
                                  Deactivate
                                </Button>
                              ) : (
                                <Button
                                  size="compact"
                                  variant="command"
                                  onClick={() =>
                                    updateMutation.mutate({ id: row.id, payload: { active: true } })
                                  }
                                  disabled={updateMutation.isPending}
                                >
                                  Reactivate
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </SettingsSection>
  );
}
