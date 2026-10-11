import { describe, expect, it } from "vitest";
import type {
  AssessedPlan,
  MaintenanceCategory,
  MaintenanceStatus,
  MaintenanceVehicle,
} from "@/lib/maintenance/types";
import {
  filterByMileage,
  isConfigured,
  needsMileageUpdate,
  notSetUpCount,
  planFor,
} from "./listHelpers";

function plan(
  category: MaintenanceCategory,
  status: MaintenanceStatus,
  mileageNeedsUpdate = false,
): AssessedPlan {
  return {
    category,
    revision: 1,
    intervalMonths: null,
    intervalKm: null,
    lastDate: null,
    lastKm: null,
    nextDate: null,
    nextKm: null,
    warningDays: 21,
    warningKm: 500,
    scheduledDate: null,
    workshop: null,
    source: "MANUAL",
    assessment: {
      status,
      daysRemaining: null,
      kmRemaining: null,
      mileageNeedsUpdate,
      reasons: [],
    },
  };
}

function vehicle(id: string, plans: AssessedPlan[]): MaintenanceVehicle {
  return { id, vehicleNumber: id, model: "M", cceOwner: null, mileage: null, plans };
}

const stale = vehicle("SNC1", [
  plan("SERVICING", "DUE_SOON", true),
  plan("TYRES", "NOT_CONFIGURED"),
  plan("BRAKES", "NOT_CONFIGURED"),
  plan("BATTERY", "NOT_CONFIGURED"),
]);
const fresh = vehicle("SNC2", [plan("SERVICING", "OVERDUE")]);

describe("maintenance list helpers", () => {
  it("counts plans that are not set up", () => {
    expect(notSetUpCount(stale)).toBe(3);
    expect(notSetUpCount(fresh)).toBe(0);
    expect(isConfigured(stale.plans[0])).toBe(true);
  });
  it("flags vehicles needing a mileage update and filters to them", () => {
    expect(needsMileageUpdate(stale)).toBe(true);
    expect(needsMileageUpdate(fresh)).toBe(false);
    expect(filterByMileage([stale, fresh], true).map((v) => v.id)).toEqual(["SNC1"]);
    expect(filterByMileage([stale, fresh], false)).toHaveLength(2);
  });
  it("finds the plan for a fixed column", () => {
    expect(planFor(stale, "TYRES")?.assessment.status).toBe("NOT_CONFIGURED");
    expect(planFor(fresh, "BATTERY")).toBeUndefined();
  });
});
