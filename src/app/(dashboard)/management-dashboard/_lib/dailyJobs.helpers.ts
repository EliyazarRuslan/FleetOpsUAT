/** Derivations for the Daily Jobs band — kept out of the components. */

import type { JobsBucket } from '@/lib/managementDashboard/types';

export interface JobsTotals {
  created: number;
  detailing: number;
  recovery: number;
  completed: number;
  cancelled: number;
  failed: number;
  open: number;
  completionPct: number;
}

export function totalsOf(buckets: readonly JobsBucket[]): JobsTotals {
  const totals: JobsTotals = { created: 0, detailing: 0, recovery: 0, completed: 0, cancelled: 0, failed: 0, open: 0, completionPct: 0 };
  for (const bucket of buckets) {
    totals.created += bucket.created;
    totals.detailing += bucket.createdDetailing;
    totals.recovery += bucket.createdRecovery;
    totals.completed += bucket.completed;
    totals.cancelled += bucket.cancelled;
    totals.failed += bucket.failed;
    totals.open += bucket.open;
  }
  const denominator = totals.created - totals.cancelled;
  totals.completionPct = denominator > 0 ? (totals.completed / denominator) * 100 : 0;
  return totals;
}

/**
 * Chart rows: a rate with a zero denominator is null, so the line shows a gap
 * instead of a false 0 %. Completion divides by created − cancelled; the
 * failed and cancelled rates divide by created.
 */
export function overviewRows(buckets: readonly JobsBucket[]): Array<Omit<JobsBucket, 'completionPct' | 'failedPct' | 'cancelledPct'> & { completionPct: number | null; failedPct: number | null; cancelledPct: number | null }> {
  return buckets.map((b) => ({
    ...b,
    completionPct: b.created - b.cancelled > 0 ? b.completionPct : null,
    failedPct: b.created > 0 ? b.failedPct : null,
    cancelledPct: b.created > 0 ? b.cancelledPct : null,
  }));
}

/** True when at least one period created a job — otherwise there is no rate to plot. */
export function hasRates(buckets: readonly JobsBucket[]): boolean {
  return buckets.some((b) => b.created > 0);
}

/** Spoken summary of the jobs-created chart for assistive tech. */
export function createdAria(buckets: readonly JobsBucket[]): string {
  if (buckets.length === 0) return 'Jobs created: no jobs in this window';
  const totals = totalsOf(buckets);
  const peak = buckets.reduce((best, bucket) => (bucket.created > best.created ? bucket : best), buckets[0]);
  return `Jobs created across ${buckets.length} periods: ${totals.created} in total (${totals.detailing} detailing, ${totals.recovery} recovery). Busiest period ${peak.label} with ${peak.created} created.`;
}

/** Spoken summary of the outcome-rates chart. */
export function ratesAria(buckets: readonly JobsBucket[]): string {
  const totals = totalsOf(buckets);
  return `Outcome rates across ${buckets.length} periods: ${totals.completionPct.toFixed(1)} percent of jobs closed overall, ${totals.cancelled} cancelled and ${totals.failed} failed.`;
}

/** Spoken summary of the day table. */
export function dayTableAria(buckets: readonly JobsBucket[]): string {
  const totals = totalsOf(buckets);
  return `Per-period job table, ${buckets.length} rows, ${totals.created} created and ${totals.completed} completed in total`;
}
