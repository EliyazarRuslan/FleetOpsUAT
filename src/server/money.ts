/**
 * Money helpers for Module F.
 *
 * All amounts are SGD decimal numbers (e.g. 12.34 means S$12.34), NOT cents.
 * This matches `formatCurrency` in `src/lib/utils.ts`, which formats a plain
 * decimal SGD number via `Intl.NumberFormat`. These are pure functions with no
 * side effects and no dependencies.
 */

/** Singapore GST rate (9%). */
export const GST_RATE = 0.09;

/**
 * Compute GST (9%) on a subtotal, rounded to 2 decimal places.
 *
 * @param subtotal - The pre-tax amount in SGD decimal.
 * @returns The GST amount in SGD decimal, rounded to 2dp.
 */
export function computeGst(subtotal: number): number {
  return Math.round(subtotal * GST_RATE * 100) / 100;
}

/**
 * Compute subtotal, tax, and total for a given subtotal.
 *
 * @param subtotal - The pre-tax amount in SGD decimal.
 * @returns An object with `subtotal` (rounded 2dp), `tax` (9% GST), and
 *   `total` (subtotal + tax, rounded 2dp), all SGD decimal numbers.
 */
export function computeTotals(subtotal: number): {
  subtotal: number;
  tax: number;
  total: number;
} {
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  // Compute GST on the same rounded base that is returned, so the tax is
  // consistent with the subtotal callers see.
  const tax = computeGst(roundedSubtotal);
  const total = Math.round((roundedSubtotal + tax) * 100) / 100;
  return { subtotal: roundedSubtotal, tax, total };
}

/**
 * Sum the `totalPrice` of a list of line items, rounded to 2 decimal places.
 *
 * @param lines - Line items, each with a `totalPrice` in SGD decimal.
 * @returns The summed total in SGD decimal, rounded to 2dp.
 */
export function sumLineTotals(lines: { totalPrice: number }[]): number {
  const sum = lines.reduce((acc, line) => acc + line.totalPrice, 0);
  return Math.round(sum * 100) / 100;
}
