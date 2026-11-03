import { describe, expect, it } from "vitest";
import { missingData, missingShort, needsDataText } from "./needsData";

const plan = (status: string, reasons: string[]) =>
  ({ assessment: { status, reasons } }) as never;

describe("missingData", () => {
  it("names each missing input in plain words", () => {
    expect(
      missingData(plan("NEEDS_DATA", ["Service date baseline needed", "Service mileage baseline needed", "Mileage reading needed"])),
    ).toEqual(["last maintenance date (or a next due date)", "last maintenance mileage (or a next due mileage)", "an odometer reading"]);
  });
  it("explains a stale reading", () => {
    expect(missingData(plan("NEEDS_DATA", ["Mileage reading is older than 30 days"]))).toEqual([
      "an odometer reading from the last 30 days",
    ]);
  });
  it("ignores due reasons", () => {
    expect(missingData(plan("NEEDS_DATA", ["Service date approaching", "Mileage reading needed"]))).toEqual(["an odometer reading"]);
  });
  it("is empty for other statuses", () => {
    expect(missingData(plan("OVERDUE", ["Mileage reading needed"]))).toEqual([]);
  });
});

describe("needsDataText", () => {
  it("joins the list into one sentence", () => {
    expect(needsDataText(plan("NEEDS_DATA", ["Service date baseline needed", "Mileage reading needed"]))).toBe(
      "Needs last maintenance date (or a next due date) and an odometer reading.",
    );
  });
  it("is null when nothing is missing", () => {
    expect(needsDataText(plan("NOT_DUE", []))).toBeNull();
  });
});

describe("missingShort", () => {
  it("is a compact table hint", () => {
    expect(missingShort(plan("NEEDS_DATA", ["Service date baseline needed", "Mileage reading is older than 30 days"]))).toBe(
      "Missing: last date, recent km",
    );
  });
  it("is empty when nothing is missing", () => {
    expect(missingShort(plan("DUE", []))).toBe("");
  });
});
