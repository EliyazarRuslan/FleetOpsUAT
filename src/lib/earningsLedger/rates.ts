/**
 * Earnings Ledger — the flat incentive rates the Employee Monthly Time Record
 * pays. Kept in lib (no server imports) so both the pure rules and the server
 * aggregators can read them without a module cycle. All money SGD.
 */
export const DETAIL_RATE = 2;
export const DAILY_WD_RATE = 10;
export const SATURDAY_RATE = 20;
export const KPI_AMOUNT = 50;
export const KPI_JOB_TARGET = 90;
