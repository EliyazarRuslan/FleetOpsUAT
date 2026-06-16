/**
 * Shared dashboard payload types for Module J (Wave 0).
 *
 * These interfaces are the contract between the dashboard API routes (which
 * build the payloads from SQL aggregates) and the UI components (which render
 * them). Keep them in lock-step across both surfaces.
 *
 * Convention notes:
 *   - `bucket` fields hold a pre-formatted chart-axis label (see
 *     `formatBucketLabel` in ./period). They are display strings, not raw
 *     dates.
 *   - `label` fields hold a human-readable category name (status, type, …).
 *   - Monetary `value` / `count` fields are plain numbers; formatting/currency
 *     is a UI concern.
 */

/** Time-bucket granularity for period-based aggregation. */
export type DashboardPeriod = 'day' | 'week' | 'month';

/** A single time-series data point keyed by a formatted bucket label. */
export interface BucketCount {
  bucket: string;
  count: number;
}

/** A single categorical data point (status / type breakdown). */
export interface LabelCount {
  label: string;
  count: number;
}

/** A categorical data point that also carries a monetary value. */
export interface LabelCountValue {
  label: string;
  count: number;
  value: number;
}

/**
 * Filters accepted by every dashboard endpoint. `period` is required and
 * governs both the bucketing granularity and the default `from`/`to` window
 * when those are omitted.
 */
export interface DashboardFilters {
  from?: string;
  to?: string;
  period: DashboardPeriod;
  branch?: string;
}

/** Management dashboard payload. */
export interface ManagementPayload {
  runRate: BucketCount[];
  cost: {
    charges: number;
    tow: number;
    workshop: number;
    total: number;
  };
  vehicleStatus: LabelCount[];
  jobStatus: LabelCount[];
  incentives: {
    total: number;
    pending: number;
    approved: number;
    paid: number;
  };
  billsValue: LabelCount[];
}

/** A row in the Traffic & Recovery driver leaderboard. */
export interface DriverPerformance {
  name: string;
  jobs: number;
  completed: number;
  earned: number;
}

/** Traffic & Recovery dashboard payload. */
export interface TrafficRecoveryPayload {
  volumeTrend: BucketCount[];
  drivers: DriverPerformance[];
  recoveryByStatus: LabelCount[];
  recoveryByType: LabelCount[];
  avgRecoveryHrs: number;
  jobStatus: LabelCount[];
  movementTrend: BucketCount[];
  pendingNew: {
    pending: number;
    new: number;
  };
}

/** Admin dashboard payload. */
export interface AdminPayload {
  billsByStatus: LabelCountValue[];
  aging: {
    d0_7: number;
    d8_30: number;
    d31_60: number;
    d60p: number;
  };
  claimsByStatus: LabelCount[];
  chargesByStatus: LabelCountValue[];
  avgApproveHrs: number;
}

/**
 * Standard API envelope used across the dashboard routes.
 *
 * NOTE: the existing API routes in this repo (e.g. /api/workshop/summary,
 * /api/analytics) return this exact `{ success, data?, error? }` shape inline
 * but do not export a shared type for it, so it is defined here for the
 * dashboard surfaces to share. `meta` supports paginated responses.
 */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  meta?: {
    total: number;
    page: number;
    limit: number;
  };
}
