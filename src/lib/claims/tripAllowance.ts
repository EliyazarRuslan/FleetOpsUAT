// Total Trip Allowance for one visit (business rule 2026-10-19): a major-job
// tier ($12/$25/$32/$40, incl. the Early Job $25) pays FLAT and replaces the
// per-detail base; a visit without a tier earns per-detail × details.
// Shared by the mobile form, the report submit, amendments, the runner link
// and the automatic claim rows so every writer stores the same total.

/** Base trip allowance in SGD per detail (mirrors fc_runner_rates per_detail). */
export const PER_DETAIL_ALLOWANCE = 2;

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function tripAllowanceTotal(details: number, tierAmount: number, perDetail: number): number {
  if (tierAmount > 0) return round2(tierAmount);
  const n = Number.isFinite(details) && details > 0 ? details : 0;
  return round2(n * perDetail);
}
