import { describe, expect, it } from "vitest";
import type { MaintenancePlan } from "@/lib/maintenance/types";
import { nextDueDefaults } from "./configureDefaults";

const plan = (over: Partial<MaintenancePlan>): MaintenancePlan => ({
  category: "SERVICING",
  revision: 1,
  intervalMonths: null,
  intervalKm: null,
  lastDate: null,
  lastKm: null,
  nextDate: null,
  nextKm: null,
  warningDays: 30,
  warningKm: 1000,
  scheduledDate: null,
  workshop: null,
  source: "MANUAL",
  ...over,
});

describe("nextDueDefaults", () => {
  it("leaves next due blank and shows the calculated value when it matches last + interval", () => {
    const result = nextDueDefaults(
      plan({ intervalMonths: 6, lastDate: "2026-04-10", nextDate: "2026-10-10", intervalKm: 10000, lastKm: 50000, nextKm: 60000 }),
    );
    expect(result).toEqual({
      nextDate: { value: "", calculated: "2026-10-10" },
      nextKm: { value: "", calculated: 60000 },
    });
  });
  it("keeps an explicit override that differs from the calculation", () => {
    const result = nextDueDefaults(
      plan({ intervalMonths: 6, lastDate: "2026-04-10", nextDate: "2026-09-01", intervalKm: 10000, lastKm: 50000, nextKm: 58000 }),
    );
    expect(result.nextDate).toEqual({ value: "2026-09-01", calculated: "2026-10-10" });
    expect(result.nextKm).toEqual({ value: "58000", calculated: 60000 });
  });
  it("keeps a next due value that cannot be calculated (no baseline)", () => {
    const result = nextDueDefaults(plan({ nextDate: "2027-01-01", nextKm: 80000 }));
    expect(result.nextDate).toEqual({ value: "2027-01-01", calculated: null });
    expect(result.nextKm).toEqual({ value: "80000", calculated: null });
  });
  it("is blank with nothing to calculate", () => {
    expect(nextDueDefaults(plan({}))).toEqual({
      nextDate: { value: "", calculated: null },
      nextKm: { value: "", calculated: null },
    });
  });
});
