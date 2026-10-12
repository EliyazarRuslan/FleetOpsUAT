import { nextDueDate } from "@/lib/maintenance/rules";
import type { MaintenancePlan } from "@/lib/maintenance/types";

interface NextDueField<T> {
  /** Starting text for the field: blank unless the plan carries a manual override. */
  value: string;
  /** Last maintenance + interval, shown as the placeholder / hint. */
  calculated: T | null;
}

/**
 * Configure-plan next-due fields. The API fills `nextDate` / `nextKm` with
 * the calculated value when no override is stored, so a value equal to the
 * calculation starts blank (blank = calculate). A value that differs, or one
 * with nothing to calculate from, is a real override and is kept so saving
 * the form does not drop it.
 */
export function nextDueDefaults(plan: MaintenancePlan): {
  nextDate: NextDueField<string>;
  nextKm: NextDueField<number>;
} {
  const dateCalc =
    plan.lastDate && plan.intervalMonths ? nextDueDate(plan.lastDate, plan.intervalMonths) : null;
  const kmCalc =
    plan.lastKm !== null && plan.intervalKm !== null ? plan.lastKm + plan.intervalKm : null;
  return {
    nextDate: {
      value: plan.nextDate && plan.nextDate !== dateCalc ? plan.nextDate : "",
      calculated: dateCalc,
    },
    nextKm: {
      value: plan.nextKm !== null && plan.nextKm !== kmCalc ? String(plan.nextKm) : "",
      calculated: kmCalc,
    },
  };
}
