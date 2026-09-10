import type {
  MaintenanceAssessment,
  MaintenancePlan,
  MileageReading,
} from "./types";

const DAY_MS = 86_400_000;
const singaporeDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** Singapore civil date; independent of the application server's timezone. */
export function singaporeToday(): string {
  return singaporeDateFormatter.format(new Date());
}

/** Calendar months, clamped to the final valid day in the target month. */
export function nextDueDate(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(`${date}T00:00:00Z`);
  target.setUTCDate(1);
  target.setUTCFullYear(year, month - 1 + months, 1);
  const lastDay = new Date(target.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

export function assessPlan(
  plan: MaintenancePlan,
  mileage: MileageReading | null,
  today: string,
): MaintenanceAssessment {
  const dateEnabled = plan.intervalMonths !== null || plan.nextDate !== null;
  const kmEnabled = plan.intervalKm !== null || plan.nextKm !== null;
  const dueDate =
    plan.nextDate ??
    (plan.lastDate && plan.intervalMonths
      ? nextDueDate(plan.lastDate, plan.intervalMonths)
      : null);
  const dueKm =
    plan.nextKm ??
    (plan.lastKm !== null && plan.intervalKm !== null
      ? plan.lastKm + plan.intervalKm
      : null);
  const daysRemaining = dueDate ? dayNumber(dueDate) - dayNumber(today) : null;
  const kmRemaining = dueKm !== null && mileage ? dueKm - mileage.km : null;
  const mileageNeedsUpdate =
    !mileage || dayNumber(today) - dayNumber(mileage.date) > 30;
  const reasons: string[] = [];
  if (
    dateEnabled &&
    daysRemaining !== null &&
    daysRemaining <= plan.warningDays
  )
    reasons.push(
      daysRemaining < 0
        ? "Service date overdue"
        : daysRemaining === 0
          ? "Service date reached"
          : "Service date approaching",
    );
  if (kmEnabled && kmRemaining !== null && kmRemaining <= plan.warningKm)
    reasons.push(
      kmRemaining < 0
        ? "Mileage threshold exceeded"
        : kmRemaining === 0
          ? "Mileage threshold reached"
          : "Mileage threshold approaching",
    );
  if (dateEnabled && dueDate === null)
    reasons.push("Service date baseline needed");
  if (kmEnabled && dueKm === null)
    reasons.push("Service mileage baseline needed");
  if (mileageNeedsUpdate)
    reasons.push(
      mileage
        ? "Mileage reading is older than 30 days"
        : "Mileage reading needed",
    );
  const remaining = [daysRemaining, kmRemaining].filter(
    (value): value is number => value !== null,
  );
  let status: MaintenanceAssessment["status"];
  if (!dateEnabled && !kmEnabled) status = "NOT_CONFIGURED";
  else if (remaining.some((value) => value < 0)) status = "OVERDUE";
  else if (remaining.some((value) => value === 0)) status = "DUE";
  else if (
    (dateEnabled && dueDate === null) ||
    (kmEnabled && (dueKm === null || mileageNeedsUpdate))
  )
    status = "NEEDS_DATA";
  else if (
    (daysRemaining !== null && daysRemaining <= plan.warningDays) ||
    (kmRemaining !== null && kmRemaining <= plan.warningKm)
  )
    status = "DUE_SOON";
  else status = "NOT_DUE";
  return { status, daysRemaining, kmRemaining, mileageNeedsUpdate, reasons };
}
