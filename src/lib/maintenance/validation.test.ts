import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mutationSchema, listQuerySchema } from "./validation";
const base = {
  requestId: "af41ae3d-b836-4c41-a518-5387c7b26966",
  category: "SERVICING",
  revision: 0,
};
const configure = {
  ...base,
  action: "configure",
  intervalMonths: 6,
  intervalKm: 10000,
  lastDate: "2026-01-31",
  lastKm: 1000,
  nextDate: null,
  nextKm: null,
  warningDays: 14,
  warningKm: 500,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-10T00:00:00Z"));
});
afterEach(() => vi.useRealTimers());
describe("maintenance mutation validation", () => {
  it("accepts intervals with matching baselines", () =>
    expect(mutationSchema.safeParse(configure).success).toBe(true));
  it("accepts explicit overdue thresholds instead of baselines", () =>
    expect(
      mutationSchema.safeParse({
        ...configure,
        lastDate: null,
        lastKm: null,
        nextDate: "2026-08-01",
        nextKm: 2000,
      }).success,
    ).toBe(true));
  it.each([
    { intervalMonths: null, intervalKm: null },
    { lastDate: null },
    { lastKm: null },
    { intervalMonths: 0 },
    { intervalKm: -1 },
    { nextKm: 999 },
    { nextDate: "2026-01-30" },
    { lastDate: "2026-02-30" },
    { lastDate: "2026-09-11" },
    { revision: -1 },
    { requestId: "bad" },
    { warningDays: 366 },
  ])("rejects invalid configuration %j", (patch) =>
    expect(mutationSchema.safeParse({ ...configure, ...patch }).success).toBe(
      false,
    ),
  );
  it.each(["2026-02-30", "2026-13-01", "2026-09-11"])(
    "rejects invalid/future reading date %s",
    (date) =>
      expect(
        mutationSchema.safeParse({ ...base, action: "mileage", date, km: 123 })
          .success,
      ).toBe(false),
  );
  it("allows current mileage zero but rejects fractions", () => {
    expect(
      mutationSchema.safeParse({
        ...base,
        action: "mileage",
        date: "2026-09-10",
        km: 0,
      }).success,
    ).toBe(true);
    expect(
      mutationSchema.safeParse({
        ...base,
        action: "mileage",
        date: "2026-09-10",
        km: 1.5,
      }).success,
    ).toBe(false);
  });
  it("accepts structurally valid past appointments for retry lookup and allows clearing them", () => {
    expect(
      mutationSchema.safeParse({
        ...base,
        action: "schedule",
        date: "2026-09-09",
        workshop: "A",
      }).success,
    ).toBe(true);
    expect(
      mutationSchema.safeParse({
        ...base,
        action: "schedule",
        date: null,
        workshop: "",
      }).success,
    ).toBe(true);
  });
  it("accepts inspection completion but rejects future completion", () => {
    const completion = {
      ...base,
      action: "complete",
      category: "TYRES",
      date: "2026-09-10",
      km: 1000,
      outcome: "INSPECTION",
      notes: "",
    };
    expect(mutationSchema.safeParse(completion).success).toBe(true);
    expect(
      mutationSchema.safeParse({ ...completion, date: "2026-09-11" }).success,
    ).toBe(false);
  });
});
it("validates query filters and pagination", () => {
  expect(listQuerySchema.parse({})).toEqual({ q: "", page: 1 });
  expect(
    listQuerySchema.parse({ page: "2", category: "TYRES", status: "DUE" }).page,
  ).toBe(2);
  expect(listQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  expect(listQuerySchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
  expect(listQuerySchema.safeParse({ status: "UNKNOWN" }).success).toBe(false);
});

it.each([
  ["SERVICING", "SERVICE", true],
  ["SERVICING", "INSPECTION", false],
  ["SERVICING", "REPLACEMENT", false],
  ["TYRES", "SERVICE", false],
  ["TYRES", "INSPECTION", true],
  ["TYRES", "REPLACEMENT", true],
  ["BRAKES", "SERVICE", false],
  ["BRAKES", "INSPECTION", true],
  ["BRAKES", "REPLACEMENT", true],
  ["BATTERY", "SERVICE", false],
  ["BATTERY", "INSPECTION", true],
  ["BATTERY", "REPLACEMENT", true],
])("validates %s outcome %s", (category, outcome, valid) => {
  expect(
    mutationSchema.safeParse({
      ...base,
      action: "complete",
      category,
      outcome,
      date: "2026-09-10",
      km: 1000,
      notes: "",
    }).success,
  ).toBe(valid);
});
