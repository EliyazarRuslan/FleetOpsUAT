'use client';

import { useQuery } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';

interface PoolInfo {
  server: string | null;
  database: string | null;
  user: string | null;
  encrypt: boolean;
}
interface SystemResponse {
  success: boolean;
  data?: { read: PoolInfo; write: PoolInfo };
}

/** Read-only environment summary: framework, DB, realtime transport. */
export default function SystemSection() {
  const { data } = useQuery<SystemResponse>({
    queryKey: ['settings', 'system'],
    queryFn: async () => {
      const res = await fetch('/api/settings/system');
      if (!res.ok) throw new Error('Failed to load system info');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const db = data?.data?.read;
  return (
    <SettingsSection
      eyebrow="Environment"
      title="System Information"
      description="Runtime versions, data sources, and realtime transport for this deployment."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="card p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="size-9 flex items-center justify-center rounded-lg bg-charcoal">
              <svg className="size-4 text-[var(--color-primary-on-dark)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">FleetOps Command Center</p>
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
            <div className="size-9 flex items-center justify-center rounded-lg bg-primary-50">
              <svg className="size-4 text-primary-accessible" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">{db?.database ?? 'GBCR_Platform'}</p>
              <p className="text-xs text-neutral-500">MSSQL Database</p>
            </div>
          </div>
          <div className="space-y-1.5 text-xs text-neutral-600">
            <div className="flex justify-between"><span className="text-neutral-400">Server</span><span className="font-mono text-xs">{db?.server ?? 'GBITR01V'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">User</span><span>{db?.user ?? 'ReadUser'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Encrypt</span><span className={db?.encrypt ? 'text-[var(--status-success-fg)] font-medium' : ''}>{db ? (db.encrypt ? 'On' : 'Off') : 'On'}</span></div>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="size-9 flex items-center justify-center rounded-lg bg-[var(--status-success-bg)]">
              <svg className="size-4 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9.348 14.651a3.75 3.75 0 010-5.303m5.304 0a3.75 3.75 0 010 5.303m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M5.106 18.894c-3.808-3.808-3.808-9.98 0-13.789m13.788 0c3.808 3.808 3.808 9.981 0 13.79M12 12h.008v.007H12V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" /></svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">Real-time</p>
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
