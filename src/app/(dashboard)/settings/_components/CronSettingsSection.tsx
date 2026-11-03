'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { toast } from '@/components/ui/Toast';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { describeCron, nextCronRun } from '../_lib/cronSchedule';
import { ErrorBanner } from './skeletons';

interface CronJob {
  key: string;
  label: string;
  description: string;
  defaultSchedule: string;
  schedule: string;
  timezone: string;
  enabled: boolean;
  source: 'database' | 'env' | 'default';
  nextRun: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

interface CronResponse {
  success: boolean;
  data?: { tableReady: boolean; jobs: CronJob[] };
  error?: string;
}

const SOURCE_LABEL: Record<CronJob['source'], string> = {
  database: 'Database',
  env: 'Environment',
  default: 'Default',
};

function formatSgt(iso: string | Date): string {
  return new Date(iso).toLocaleString('en-SG', {
    timeZone: 'Asia/Singapore',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function nextRunText(next: Date | null, enabled: boolean): string {
  if (!enabled) return 'Not scheduled (disabled)';
  return next ? `${formatSgt(next)} SGT` : '—';
}

/** One editable job card — schedule, timezone, enabled, per-card save. */
function CronJobCard({ job }: { job: CronJob }) {
  const queryClient = useQueryClient();
  const [schedule, setSchedule] = useState(job.schedule); // react-doctor-disable-line react-doctor/no-derived-useState -- user-editable draft seeded once from props; card key remounts on server change
  const [timezone, setTimezone] = useState(job.timezone); // react-doctor-disable-line react-doctor/no-derived-useState -- user-editable draft seeded once from props; card key remounts on server change
  const [enabled, setEnabled] = useState(job.enabled); // react-doctor-disable-line react-doctor/no-derived-useState -- user-editable draft seeded once from props; card key remounts on server change

  const dirty =
    schedule.trim() !== job.schedule || timezone.trim() !== job.timezone || enabled !== job.enabled;
  const people = usePeopleDirectory({ includeWebUsers: true });
  // The clock the preview counts from; fixed per mount so renders stay pure.
  const [now] = useState(() => new Date());
  const preview = describeCron(schedule);
  const nextRun = enabled ? nextCronRun(schedule, now, timezone.trim() || 'Asia/Singapore') : null;

  const saveMutation = useMutation<{ success: boolean; error?: string }, Error>({
    mutationFn: async () => {
      const res = await fetch('/api/settings/cron', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobKey: job.key,
          schedule: schedule.trim(),
          timezone: timezone.trim(),
          enabled,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to save schedule');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to save schedule');
      return json;
    },
    onSuccess: () => {
      toast.success(`${job.label} saved — scheduler picks it up within a minute`);
      queryClient.invalidateQueries({ queryKey: ['settings', 'cron'] });
    },
    onError: (err) => toast.error(err.message),
  });

  return (
    <div className="card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-charcoal">{job.label}</h3>
            <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-xs font-semibold text-neutral-500" title="Where the active schedule comes from">
              {SOURCE_LABEL[job.source]}
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500">{job.description}</p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium text-charcoal">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="size-4 accent-[var(--color-primary)]"
          />
          Enabled
        </label>
      </div>

      <div className="mt-5 grid gap-4 border-t border-neutral-100 pt-5 sm:grid-cols-2">
        <Input
          id={`cron-schedule-${job.key}`}
          label="Schedule (cron)"
          value={schedule}
          onChange={(e) => setSchedule(e.target.value)}
          placeholder={job.defaultSchedule}
          spellCheck={false}
          className="font-mono"
          error={preview === null ? 'Not a valid 5-field cron, e.g. "0 2 * * *"' : undefined}
          hint={`${preview} · default ${job.defaultSchedule}`}
        />
        <Input
          id={`cron-tz-${job.key}`}
          label="Timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          placeholder="Asia/Singapore"
          spellCheck={false}
          hint="IANA name, e.g. Asia/Singapore"
        />
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-neutral-500">
          <span className="font-semibold text-neutral-500">Next run</span>{' '}
          {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- computed from the client clock; element suppresses hydration warning */}
          <span className="font-medium text-charcoal" suppressHydrationWarning>{nextRunText(nextRun, enabled)}</span>
          {dirty && <span className="ml-1 text-neutral-400">(after save)</span>}
          {job.updatedAt && (
            <span className="ml-3 text-neutral-400">
              Updated {formatSgt(job.updatedAt)}
              {job.updatedBy ? ` by ${people.name(job.updatedBy)}` : ''}
            </span>
          )}
        </div>
        <Button
          onClick={() => saveMutation.mutate()}
          disabled={!dirty || preview === null || saveMutation.isPending}
          loading={saveMutation.isPending}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

/**
 * Settings → Scheduled Jobs. Admin-configurable cron schedules for the
 * background jobs in server.ts. The scheduler re-reads fc_cron_settings
 * every minute, so saved changes apply without a restart.
 */
export default function CronSettingsSection() {
  const { data, isLoading, isError, refetch } = useQuery<CronResponse>({
    queryKey: ['settings', 'cron'],
    queryFn: async () => {
      const res = await fetch('/api/settings/cron');
      if (!res.ok) throw new Error('Failed to load cron settings');
      return res.json();
    },
    staleTime: 30 * 1000,
  });

  const payload = data?.data;

  return (
    <SettingsSection
      eyebrow="Administration"
      title="Scheduled Jobs"
      description="Background job schedules (5-field cron). Changes are picked up by the scheduler within a minute — no restart needed."
    >
      {isLoading && <p className="text-sm text-neutral-500">Loading scheduled jobs…</p>}
      {isError && <ErrorBanner message="Failed to load scheduled jobs." onRetry={() => refetch()} />}

      {payload && !payload.tableReady && (
        <div className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--status-warning-bg)] p-4 text-sm text-[var(--status-warning-fg)]">
          <p className="font-semibold">Settings table not migrated yet</p>
          <p className="mt-1">
            Schedules below come from environment variables / defaults and are read-only until you run{' '}
            <span className="font-mono text-xs">npx tsx scripts/add-cron-settings.ts</span>.
          </p>
        </div>
      )}

      {payload && (
        <div className="space-y-4">
          {payload.jobs.map((job) => (
            <CronJobCard key={`${job.key}-${job.schedule}-${job.timezone}-${job.enabled}`} job={job} />
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
