'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { humanizeRole, roleTone } from '../_lib/types';

export interface ActiveSession {
  id: number;
  email: string;
  full_name: string;
  role: string;
  roles: string[];
  last_login_at: string | null;
  last_activity_at: string | null;
  presence: 'online' | 'idle';
}

/** Humanize a past timestamp as a coarse relative label, e.g. "just now",
 *  "3 min ago", "1 hr ago". Presence tops out at 30 min so hours are rare. */
function relativeFromNow(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return 'just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins === 1) return '1 min ago';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  return hrs === 1 ? '1 hr ago' : `${hrs} hr ago`;
}

const DATE_OPTS: Intl.DateTimeFormatOptions = {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore',
};

/** Populated sessions list — mobile cards plus desktop/tablet table. */
export default function ActiveSessionsList({ sessions }: { sessions: ActiveSession[] }) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Mobile card view */}
      <div className="md:hidden divide-y divide-neutral-100">
        {sessions.map((s) => (
          <div key={s.id} className="px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-charcoal truncate">{s.full_name || s.email}</span>
              <StatusBadge
                tone={s.presence === 'online' ? 'success' : 'warning'}
                size="sm"
              >
                {s.presence === 'online' ? 'Online' : 'Idle'}
              </StatusBadge>
            </div>
            <p className="text-xs text-neutral-500 truncate">{s.email}</p>
            <div className="flex flex-wrap gap-1">
              {s.roles.map((r) => (
                <StatusBadge key={r} tone={roleTone(r)} size="sm">{humanizeRole(r)}</StatusBadge>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-neutral-400">
              <span>Active {relativeFromNow(s.last_activity_at)}</span>
              {s.last_login_at && (
                // react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning
                <span suppressHydrationWarning>Login {new Date(s.last_login_at).toLocaleString('en-SG', DATE_OPTS)}</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop / tablet table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-3 py-2 text-left label-th whitespace-nowrap">User</th>
              <th className="px-3 py-2 text-left label-th whitespace-nowrap">Roles</th>
              <th className="px-3 py-2 text-left label-th whitespace-nowrap">Presence</th>
              <th className="px-3 py-2 text-left label-th whitespace-nowrap">Last Active</th>
              <th className="px-3 py-2 text-left label-th whitespace-nowrap">Last Login</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {sessions.map((s) => (
              <tr key={s.id} className="hover:bg-neutral-50/50">
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <span className="block font-medium text-charcoal">{s.full_name || s.email}</span>
                  <span className="block text-neutral-400">{s.email}</span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {s.roles.map((r) => (
                      <StatusBadge key={r} tone={roleTone(r)} size="sm">{humanizeRole(r)}</StatusBadge>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge tone={s.presence === 'online' ? 'success' : 'warning'} size="sm">
                    {s.presence === 'online' ? 'Online' : 'Idle'}
                  </StatusBadge>
                </td>
                <td className="px-3 py-2.5 text-neutral-600 whitespace-nowrap">{relativeFromNow(s.last_activity_at)}</td>
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap" suppressHydrationWarning>
                  {s.last_login_at ? new Date(s.last_login_at).toLocaleString('en-SG', DATE_OPTS) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
