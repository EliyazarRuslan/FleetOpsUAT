import type { MaintenanceStatus } from "@/lib/maintenance/types";

export const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  NOT_CONFIGURED: "Not configured",
  NOT_DUE: "Not due",
  DUE_SOON: "Due soon",
  DUE: "Due",
  OVERDUE: "Overdue",
  NEEDS_DATA: "Needs data",
};
const dateFormatter = new Intl.DateTimeFormat("en-SG", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function displayDate(date: string | null) {
  return date
    ? dateFormatter.format(new Date(`${date.slice(0, 10)}T00:00:00Z`))
    : "Not set";
}
export function displayKm(km: number | null) {
  return km === null ? "Not set" : `${km.toLocaleString("en-SG")} km`;
}
