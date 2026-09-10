import { describe, expect, it, vi, afterEach } from "vitest";
import { assessPlan, nextDueDate, singaporeToday } from "./rules";
import type { MaintenancePlan } from "./types";
const plan = (changes: Partial<MaintenancePlan> = {}): MaintenancePlan => ({
  category: "SERVICING",
  revision: 0,
  intervalMonths: null,
  intervalKm: null,
  lastDate: null,
  lastKm: null,
  nextDate: null,
  nextKm: null,
  warningDays: 14,
  warningKm: 500,
  scheduledDate: null,
  workshop: null,
  source: "manual",
  ...changes,
});
const reading = { km: 10000, date: "2026-09-10", source: "CCE" };
afterEach(() => vi.useRealTimers());
describe("maintenance assessment", () => {
  it("leaves absent schedules unconfigured", () =>
    expect(assessPlan(plan(), null, "2026-09-10").status).toBe(
      "NOT_CONFIGURED",
    ));
  it.each([
    ["2026-09-09", "OVERDUE"],
    ["2026-09-10", "DUE"],
    ["2026-09-24", "DUE_SOON"],
    ["2026-09-25", "NOT_DUE"],
  ])("uses date boundary %s", (nextDate, status) =>
    expect(assessPlan(plan({ nextDate }), reading, "2026-09-10").status).toBe(
      status,
    ),
  );
  it.each([
    [9999, "OVERDUE"],
    [10000, "DUE"],
    [10500, "DUE_SOON"],
    [10501, "NOT_DUE"],
  ])("uses mileage boundary %s", (nextKm, status) =>
    expect(assessPlan(plan({ nextKm }), reading, "2026-09-10").status).toBe(
      status,
    ),
  );
  it("uses whichever threshold comes first", () =>
    expect(
      assessPlan(
        plan({ nextDate: "2027-01-01", nextKm: 9999 }),
        reading,
        "2026-09-10",
      ).status,
    ).toBe("OVERDUE"));
  it("derives dates and mileage from baselines", () =>
    expect(
      assessPlan(
        plan({
          lastDate: "2026-03-10",
          intervalMonths: 6,
          lastKm: 0,
          intervalKm: 10000,
        }),
        reading,
        "2026-09-10",
      ),
    ).toMatchObject({ status: "DUE", daysRemaining: 0, kmRemaining: 0 }));
  it("requires missing baselines and missing readings", () => {
    expect(
      assessPlan(plan({ intervalMonths: 6 }), reading, "2026-09-10").status,
    ).toBe("NEEDS_DATA");
    expect(
      assessPlan(plan({ nextKm: 12000 }), null, "2026-09-10"),
    ).toMatchObject({ status: "NEEDS_DATA", mileageNeedsUpdate: true });
  });
  it("stale readings do not conceal a known due threshold", () =>
    expect(
      assessPlan(
        plan({ nextDate: "2026-09-09", nextKm: 12000 }),
        { ...reading, date: "2026-08-01" },
        "2026-09-10",
      ),
    ).toMatchObject({ status: "OVERDUE", mileageNeedsUpdate: true }));
  it("flags readings only after 30 calendar days", () => {
    expect(
      assessPlan(
        plan({ nextKm: 12000 }),
        { ...reading, date: "2026-08-11" },
        "2026-09-10",
      ).mileageNeedsUpdate,
    ).toBe(false);
    expect(
      assessPlan(
        plan({ nextKm: 12000 }),
        { ...reading, date: "2026-08-10" },
        "2026-09-10",
      ),
    ).toMatchObject({ status: "NEEDS_DATA", mileageNeedsUpdate: true });
  });
  it("retains known due status even with an incomplete other baseline", () =>
    expect(
      assessPlan(
        plan({ nextDate: "2026-09-10", intervalKm: 10000 }),
        null,
        "2026-09-10",
      ).status,
    ).toBe("DUE"));
});
describe("calendar", () => {
  it.each([
    ["2024-01-31", 1, "2024-02-29"],
    ["2025-01-31", 1, "2025-02-28"],
    ["2024-02-29", 12, "2025-02-28"],
    ["2026-12-31", 2, "2027-02-28"],
  ])("clamps %s plus %s months", (date, months, result) =>
    expect(nextDueDate(date, months)).toBe(result),
  );
  it("uses Singapore day at UTC boundary", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-09T16:01:00Z"));
    expect(singaporeToday()).toBe("2026-09-10");
  });
});
