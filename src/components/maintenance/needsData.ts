import type { AssessedPlan } from "@/lib/maintenance/types";

/** Assessment reasons (lib/maintenance/rules.ts) that mean an input is missing. */
const MISSING_BY_REASON: Record<string, string> = {
  "Service date baseline needed": "last maintenance date (or a next due date)",
  "Service mileage baseline needed": "last maintenance mileage (or a next due mileage)",
  "Mileage reading needed": "an odometer reading",
  "Mileage reading is older than 30 days": "an odometer reading from the last 30 days",
};

/** What a "Needs data" plan is missing, in plain words; empty for any other status. */
export function missingData(plan: Pick<AssessedPlan, "assessment">): string[] {
  if (plan.assessment.status !== "NEEDS_DATA") return [];
  return plan.assessment.reasons.flatMap((reason) => {
    const text = MISSING_BY_REASON[reason];
    return text ? [text] : [];
  });
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "Needs last maintenance date and an odometer reading." — null when nothing is missing. */
export function needsDataText(plan: Pick<AssessedPlan, "assessment">): string | null {
  const missing = missingData(plan);
  return missing.length ? `Needs ${joinList(missing)}.` : null;
}

const SHORT_BY_REASON: Record<string, string> = {
  "Service date baseline needed": "last date",
  "Service mileage baseline needed": "last km",
  "Mileage reading needed": "km reading",
  "Mileage reading is older than 30 days": "recent km",
};

/** Compact table-cell hint: "Missing: last date, recent km"; '' when nothing is missing. */
export function missingShort(plan: Pick<AssessedPlan, "assessment">): string {
  if (plan.assessment.status !== "NEEDS_DATA") return "";
  const parts = plan.assessment.reasons.flatMap((r) => (SHORT_BY_REASON[r] ? [SHORT_BY_REASON[r]] : []));
  return parts.length ? `Missing: ${parts.join(", ")}` : "";
}
