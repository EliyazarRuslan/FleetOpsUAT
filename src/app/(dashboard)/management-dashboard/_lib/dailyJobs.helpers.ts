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

/** Spoken summary of the overview chart for assistive tech. */
/** Chart rows: a bucket with nothing created has no rate, so its % keys become null and the lines skip it. */
export function overviewRows(buckets: readonly JobsBucket[]): Array<Omit<JobsBucket, 'completionPct' | 'failedPct' | 'cancelledPct'> & { completionPct: number | null; failedPct: number | null; cancelledPct: number | null }> {
  return buckets.map((b) => (b.created > 0 ? b : { ...b, completionPct: null, failedPct: null, cancelledPct: null }));
}

export function overviewAria(buckets: readonly JobsBucket[]): string {
  if (buckets.length === 0) return 'Performance overview: no jobs in this window';
  const totals = totalsOf(buckets);
  const peak = buckets.reduce((best, bucket) => (bucket.created > best.created ? bucket : best), buckets[0]);
  return `Performance overview across ${buckets.length} periods: ${totals.created} jobs created (${totals.detailing} detailing, ${totals.recovery} recovery), ${totals.completed} completed, ${totals.completionPct.toFixed(1)} percent completion. Busiest period ${peak.label} with ${peak.created} created.`;
}

/** Spoken summary of the day table. */
export function dayTableAria(buckets: readonly JobsBucket[]): string {
  const totals = totalsOf(buckets);
  return `Per-period job table, ${buckets.length} rows, ${totals.created} created and ${totals.completed} completed in total`;
}
