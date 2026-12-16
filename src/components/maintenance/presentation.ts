import { fmtNumber } from '@/lib/format/number';
import { fmtDate } from "@/lib/format/date";
import type { MaintenanceStatus } from "@/lib/maintenance/types";

/** Due-status filter options, in severity order. Labels come from `statusLabel()`. */
export const STATUS_OPTIONS: readonly MaintenanceStatus[] = [
  "OVERDUE",
  "DUE",
  "DUE_SOON",
  "NEEDS_DATA",
  "NOT_DUE",
  "NOT_CONFIGURED",
];

export function displayDate(date: string | null) {
  return fmtDate(date ? date.slice(0, 10) : null, "Not set");
}
export function displayKm(km: number | null) {
  return km === null ? "Not set" : `${fmtNumber(km)} km`;
}
