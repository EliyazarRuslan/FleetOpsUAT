// Pure helpers behind the SLA breach banner: group by vehicle, the planner
// deep link, and the one-line description with a readable age.

import { fmtDuration } from '@/lib/format/duration';

export interface SlaBreach {
  id: string;
  type: string;
  severity: 'warn' | 'breach';
  vehicleNo: string | null;
  customer: string | null;
  thresholdMinutes: number;
  actualMinutes: number;
  message: string;
  href: string;
  /** Source record id (planner job id or breakdown case id). */
  caseId?: string | null;
  /** Planner job date (yyyy-MM-dd) for planner-job rules. */
  jobDate?: string | null;
}

export interface VehicleBreachGroup {
  key: string;
  vehicleNo: string | null;
  customer: string | null;
  /** Worst severity in the group. */
  severity: 'warn' | 'breach';
  items: SlaBreach[];
}

/** Rules whose source is a Command Center planner job (opened by `?job=`). */
const PLANNER_JOB_TYPES = new Set(['WAITLIST_AGED', 'RTR_AGED']);

const TYPE_TEXT: Record<string, { label: string; action: string }> = {
  RECOVERY_IDLE: { label: 'Recovery idle', action: 'no dispatch yet' },
  WAITLIST_AGED: { label: 'On the wait list', action: 'needs a slot or closing' },
  BREAKDOWN_NO_REPL: { label: 'No replacement for', action: 'none assigned' },
  RTR_AGED: { label: 'Ready to return', action: 'vehicle not collected back' },
};

function plateKey(plate: string | null): string | null {
  const p = plate?.trim().toUpperCase();
  return p ? p : null;
}

/** One group per vehicle, in the API's severity-then-age order. */
export function groupByVehicle(breaches: readonly SlaBreach[]): VehicleBreachGroup[] {
  const groups: VehicleBreachGroup[] = [];
  const byPlate = new Map<string, VehicleBreachGroup>();
  for (const b of breaches) {
    const plate = plateKey(b.vehicleNo);
    const existing = plate ? byPlate.get(plate) : undefined;
    if (existing) {
      existing.items = [...existing.items, b];
      existing.customer = existing.customer ?? b.customer;
      if (b.severity === 'breach') existing.severity = 'breach';
      continue;
    }
    const group: VehicleBreachGroup = {
      key: plate ?? `id:${b.id}`, vehicleNo: plate, customer: b.customer, severity: b.severity, items: [b],
    };
    groups.push(group);
    if (plate) byPlate.set(plate, group);
  }
  return groups;
}

/** Planner jobs open on their own row (`?date=&job=`); other rules keep the API link. */
export function breachHref(b: SlaBreach): string {
  if (!PLANNER_JOB_TYPES.has(b.type) || !b.caseId || !b.jobDate) return b.href;
  return `/command-center?date=${encodeURIComponent(b.jobDate)}&job=${encodeURIComponent(b.caseId)}`;
}

/** "Recovery idle 1h 15m · no dispatch yet". */
export function breachLine(b: SlaBreach): string {
  const text = TYPE_TEXT[b.type];
  if (!text) return b.message;
  return `${text.label} ${fmtDuration(b.actualMinutes)} · ${text.action}`;
}
