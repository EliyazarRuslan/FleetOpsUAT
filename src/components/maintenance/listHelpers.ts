import type {
  AssessedPlan,
  MaintenanceCategory,
  MaintenanceVehicle,
} from "@/lib/maintenance/types";

/** Short one-line column headers for the four fixed maintenance columns. */
export const CATEGORY_COLUMN_LABELS: Record<MaintenanceCategory, string> = {
  SERVICING: "Servicing",
  TYRES: "Tyres",
  BRAKES: "Brakes",
  BATTERY: "Battery",
};

export function isConfigured(plan: AssessedPlan): boolean {
  return plan.assessment.status !== "NOT_CONFIGURED";
}

/** Plans that have not been set up yet ("3 not set up"). */
export function notSetUpCount(vehicle: MaintenanceVehicle): number {
  return vehicle.plans.filter((plan) => !isConfigured(plan)).length;
}

/** True when any plan flags the dated mileage as stale or missing. */
export function needsMileageUpdate(vehicle: MaintenanceVehicle): boolean {
  return vehicle.plans.some((plan) => plan.assessment.mileageNeedsUpdate);
}

export function planFor(
  vehicle: MaintenanceVehicle,
  category: MaintenanceCategory,
): AssessedPlan | undefined {
  return vehicle.plans.find((plan) => plan.category === category);
}

export function filterByMileage(
  vehicles: readonly MaintenanceVehicle[],
  mileageOnly: boolean,
): MaintenanceVehicle[] {
  return mileageOnly ? vehicles.filter(needsMileageUpdate) : [...vehicles];
}
