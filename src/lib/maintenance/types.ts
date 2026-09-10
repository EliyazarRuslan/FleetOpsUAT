export const MAINTENANCE_CATEGORIES = [
  "SERVICING",
  "TYRES",
  "BRAKES",
  "BATTERY",
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  SERVICING: "Routine servicing",
  TYRES: "Tyre inspection",
  BRAKES: "Brake inspection",
  BATTERY: "Battery inspection",
};
export type MaintenanceStatus =
  "NOT_CONFIGURED" | "NOT_DUE" | "DUE_SOON" | "DUE" | "OVERDUE" | "NEEDS_DATA";
export interface MileageReading {
  km: number;
  date: string;
  source: string;
}
export interface MaintenancePlan {
  category: MaintenanceCategory;
  revision: number;
  intervalMonths: number | null;
  intervalKm: number | null;
  lastDate: string | null;
  lastKm: number | null;
  nextDate: string | null;
  nextKm: number | null;
  warningDays: number;
  warningKm: number;
  scheduledDate: string | null;
  workshop: string | null;
  source: string;
}
export interface MaintenanceAssessment {
  status: MaintenanceStatus;
  daysRemaining: number | null;
  kmRemaining: number | null;
  mileageNeedsUpdate: boolean;
  reasons: string[];
}
export interface AssessedPlan extends MaintenancePlan {
  assessment: MaintenanceAssessment;
}
export interface MaintenanceVehicle {
  id: string;
  vehicleNumber: string;
  model: string;
  cceOwner: string | null;
  mileage: MileageReading | null;
  plans: AssessedPlan[];
}
export interface MaintenanceHistory {
  id: string;
  category: MaintenanceCategory;
  date: string;
  km: number;
  outcome: "SERVICE" | "INSPECTION" | "REPLACEMENT";
  notes: string;
  performedBy: string;
}
export interface MaintenanceDetail extends MaintenanceVehicle {
  history: MaintenanceHistory[];
}
export interface MaintenanceList {
  data: MaintenanceVehicle[];
  meta: { total: number; page: number; pageSize: number };
}
