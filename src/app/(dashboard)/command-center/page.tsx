'use client';

import { useState } from 'react';
import { useCommandCenter } from '@/hooks/useCommandCenter';
import DispatchEditRow from '@/components/dispatch/DispatchEditRow';
import NewJobModal from '@/components/dispatch/NewJobModal';
import SlotChecker from '@/components/dispatch/SlotChecker';
import type { HeroMetric } from '@/types/command-center';

// Fallback data when DB is empty or unavailable
const fallbackHeroMetrics: HeroMetric[] = [
  { label: 'Jobs Planned', value: 0, detail: 'No data yet', tone: 'neutral' },
  { label: 'Replacement Ready', value: 0, detail: 'No data yet', tone: 'ready' },
  { label: 'Open Breakdowns', value: 0, detail: 'No data yet', tone: 'neutral' },
  { label: 'Pending QC', value: 0, detail: 'No data yet', tone: 'neutral' },
];

function metricToneClasses(tone: string): string {
  if (tone === 'critical') return 'border-red-200 bg-red-50 text-red-700';
  if (tone === 'warning') return 'border-amber-200 bg-amber-50 text-amber-700';
  if (tone === 'ready') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  return 'border-white/10 bg-white/5 text-white';
}

function breakdownToneClasses(severity: string): string {
  if (severity === 'CRITICAL') return 'bg-red-100 text-red-700';
  if (severity === 'HIGH') return 'bg-amber-100 text-amber-700';
  return 'bg-sky-100 text-sky-700';
}


export default function CommandCenterPage() {
  const [showNewJob, setShowNewJob] = useState(false);
  const [showSlotCheck, setShowSlotCheck] = useState(false);
  const { data, isLoading, isError, dataUpdatedAt } = useCommandCenter();

  const heroMetrics = data?.heroMetrics ?? fallbackHeroMetrics;
  const dispatchPulse = data?.dispatchPulse ?? [];
  const breakdownDesk = data?.breakdownDesk ?? [];
  const replacementPool = data?.replacementPool ?? [];
  const exceptionQueue = data?.exceptionQueue ?? [];
  const liveFeed = data?.liveFeed ?? [];
  const pendingCce: { id: string; type: string; vehicleNumber: string; cceOwner: string | null; summary: string; severity: string }[] = (data as unknown as Record<string, unknown>)?.pendingCce as { id: string; type: string; vehicleNumber: string; cceOwner: string | null; summary: string; severity: string }[] ?? [];

  const now = new Date();
  const greeting =
    now.getHours() < 12
      ? 'Morning control window'
      : now.getHours() < 17
        ? 'Day operations in motion'
        : 'Evening recovery watch';
  const dateLabel = now.toLocaleDateString('en-SG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const lastRefresh = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    : null;

  return (
    <div className="space-y-6 animate-fade-in">
      {isError && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <svg className="h-5 w-5 shrink-0 text-red-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-red-700">Data feed offline</p>
            <p className="text-xs text-red-600 mt-0.5">
              Showing last known values{lastRefresh ? ` from ${lastRefresh}` : ''}. Live updates will resume when the connection recovers.
            </p>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-2xl bg-charcoal px-5 py-5 sm:px-7 sm:py-7 text-white shadow-[0_24px_80px_rgba(15,23,42,0.18)]">
        <div className="absolute inset-y-0 right-0 w-80 bg-[radial-gradient(circle_at_top_right,rgba(234,179,8,0.22),transparent_58%)]" />
        <div className="absolute bottom-0 left-0 h-40 w-40 rounded-full bg-white/5 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:gap-6">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
            <div className="space-y-1.5">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.24em] text-white/45">
                Ops Command Center
              </p>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-3xl xl:text-[40px] font-semibold tracking-tight">
                  {greeting}
                </h1>
                <p className="hidden sm:block max-w-2xl text-sm text-white/55 sm:text-base">
                  Daily planning, breakdown action, and replacement pressure in one operating view.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <button
                onClick={() => setShowSlotCheck(true)}
                className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 sm:px-4 sm:py-3 text-left transition-colors hover:bg-white/15"
              >
                <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">Quick Check</p>
                <p className="mt-0.5 text-xs sm:text-sm font-medium text-white/85">Slot Availability</p>
              </button>
              <div className="flex items-center gap-2 sm:gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 sm:px-4 sm:py-3">
                <div className="flex h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-emerald-400/15">
                  <div className={`h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full ${isError ? 'bg-red-400' : isLoading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'} pulse-dot`} />
                </div>
                <div>
                  <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
                    {isError ? 'Error' : 'Live'}
                  </p>
                  <p className="text-xs sm:text-sm font-medium text-white/85">
                    {lastRefresh ?? 'every 15s'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {heroMetrics.map((metric) => (
              <div
                key={metric.label}
                className={`rounded-xl border px-3 py-3 sm:px-4 sm:py-4 ${metricToneClasses(metric.tone)}`}
              >
                <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.16em] opacity-80">
                  {metric.label}
                </p>
                <div className="mt-2 sm:mt-3 flex items-end justify-between gap-2">
                  <span className="text-2xl sm:text-3xl font-semibold">{metric.value}</span>
                  <span className="text-right text-[10px] sm:text-xs opacity-80 leading-tight">{metric.detail}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Day Planner + Breakdown/Live Feed */}
      <section className="grid gap-5 xl:grid-cols-[1.45fr_0.9fr]">
        <div className="card overflow-hidden p-0">
          <div className="border-b border-neutral-100 px-6 py-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
                  Day Planner
                </p>
                <h2 className="mt-1 text-xl font-semibold text-charcoal">Today&apos;s dispatch pulse</h2>
              </div>
              <div className="flex items-center gap-2">
                <div className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-500">
                  {dispatchPulse.length} windows
                </div>
                <button
                  onClick={() => setShowNewJob(true)}
                  className="rounded-full bg-charcoal px-3 py-1 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  + Add Job
                </button>
              </div>
            </div>
          </div>

          {dispatchPulse.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-neutral-400">
              No jobs scheduled for today
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {dispatchPulse.map((item) => (
                <DispatchEditRow key={item.jobId} job={item} />
              ))}
            </div>
          )}
        </div>

        <div className="space-y-5">
          {/* Breakdown Desk */}
          <div className="card p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
                  Breakdown Desk
                </p>
                <h2 className="mt-1 text-xl font-semibold text-charcoal">Fast-response board</h2>
              </div>
              <div className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
                {breakdownDesk.length} open
              </div>
            </div>

            {breakdownDesk.length === 0 ? (
              <div className="mt-5 flex flex-col items-center gap-2 rounded-xl bg-emerald-50 px-4 py-5 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <p className="text-sm font-semibold text-emerald-700">All clear</p>
                <p className="text-xs text-emerald-600/80">No active breakdowns. Coordinators free to focus on planned dispatches.</p>
                <a
                  href="/recoveries"
                  className="mt-1 inline-flex min-h-[36px] items-center rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  Report Breakdown
                </a>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                {breakdownDesk.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-neutral-100 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-charcoal">{item.vehicle}</p>
                        <p className="mt-1 text-sm text-neutral-500">{item.issue}</p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${breakdownToneClasses(item.severity)}`}
                      >
                        {item.severity}
                      </span>
                    </div>
                    <div className="mt-4 flex items-center justify-between text-sm">
                      <span className="font-medium text-charcoal">{item.action}</span>
                      <span className="text-neutral-400">{item.eta}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Feed */}
          <div className="card p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
              Live Feed
            </p>
            <h2 className="mt-1 text-xl font-semibold text-charcoal">Recent operations activity</h2>
            {liveFeed.length === 0 ? (
              <div className="mt-5 rounded-2xl bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-400">
                No recent activity
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                {liveFeed.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-start gap-3 rounded-2xl bg-neutral-50 px-4 py-3"
                  >
                    <div className="mt-1 h-2.5 w-2.5 rounded-full bg-primary" />
                    <p className="text-sm text-neutral-600">
                      <span className="font-medium">{event.timestamp}</span> {event.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Pending CCE Queue */}
      {pendingCce.length > 0 && (
        <section className="card border-amber-200 bg-amber-50/20 p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-600">Pending CCE</p>
              <h2 className="mt-1 text-lg font-semibold text-charcoal">Cases needing CCE attention</h2>
            </div>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
              {pendingCce.length} open
            </span>
          </div>
          <div className="mt-4 space-y-2">
            {pendingCce.map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-sm">
                <span className="font-semibold text-charcoal text-sm">{c.vehicleNumber}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  c.severity === 'CRITICAL' ? 'bg-red-100 text-red-700' :
                  c.severity === 'HIGH' ? 'bg-amber-100 text-amber-700' :
                  'bg-sky-100 text-sky-700'
                }`}>{c.severity}</span>
                <span className="flex-1 text-xs text-neutral-600 truncate">{c.summary}</span>
                {c.cceOwner && <span className="text-xs text-neutral-400">{c.cceOwner}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Replacement Pool + Exceptions + Wallboard */}
      <section className="grid gap-5 lg:grid-cols-[1fr_1fr_0.92fr]">
        {/* Replacement Pool */}
        <div className="card p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
                Replacement Pool
              </p>
              <h2 className="mt-1 text-xl font-semibold text-charcoal">Capacity pressure</h2>
            </div>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {replacementPool.reduce((sum, i) => sum + i.count, 0)} total
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {replacementPool.map((item) => (
              <div key={item.label} className="rounded-2xl bg-neutral-50 p-4">
                <p className="text-sm font-medium text-neutral-500">{item.label}</p>
                <div className="mt-3 flex items-end justify-between gap-3">
                  <span className="text-3xl font-semibold text-charcoal">{item.count}</span>
                  <span className="max-w-[120px] text-right text-xs text-neutral-400">
                    {item.note}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Exceptions */}
        <div className="card p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
            Exceptions
          </p>
          <h2 className="mt-1 text-xl font-semibold text-charcoal">Recovery queue</h2>
          {exceptionQueue.length === 0 ? (
            <div className="mt-5 rounded-2xl bg-emerald-50 px-4 py-6 text-center text-sm text-emerald-700">
              No open exceptions
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {exceptionQueue.map((item) => (
                <div key={item.id} className="rounded-2xl border border-neutral-100 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-charcoal">{item.title}</p>
                      <p className="mt-1 text-sm text-neutral-500">{item.description}</p>
                    </div>
                    <div className="rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-700">
                      {item.count}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Wallboard */}
        <div className="card bg-[linear-gradient(180deg,rgba(15,23,42,0.97),rgba(15,23,42,0.9))] p-6 text-white">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
            Main Screen
          </p>
          <h2 className="mt-1 text-xl font-semibold">Wallboard readiness</h2>
          <p className="mt-3 text-sm leading-6 text-white/60">
            This view is structured for multi-screen use: coordinators work here while a big-screen
            wallboard shows live planner, breakdown urgency, and replacement pressure on a
            15-second polling loop.
          </p>

          <div className="mt-6 grid gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
                Shared state
              </p>
              <p className="mt-2 text-sm text-white/80">All dashboards read the same operational dataset.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
                Polling mode
              </p>
              <p className="mt-2 text-sm text-white/80">
                Auto-refreshing every 15 seconds. Last sync: {lastRefresh ?? 'pending'}.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
                Data source
              </p>
              <p className="mt-2 text-sm text-white/80">
                SQL Server via Prisma ORM. Fabric vehicle master sync planned.
              </p>
            </div>
          </div>
        </div>
      </section>

      <NewJobModal isOpen={showNewJob} onClose={() => setShowNewJob(false)} />
      <SlotChecker isOpen={showSlotCheck} onClose={() => setShowSlotCheck(false)} />
    </div>
  );
}
