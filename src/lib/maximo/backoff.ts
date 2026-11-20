// Retry schedule for the Maximo sync (spec 2026-11-20): minutes between attempts.
export const RETRY_DELAYS_MIN = [1, 2, 5, 15, 30, 60] as const;
export const MAX_ATTEMPTS = 12;
export const HELD_RECHECK_MIN = 30;

/** Delay before the next attempt, given how many attempts have been made (1-based). */
export function retryDelayMinutes(attempts: number): number {
  const index = Math.min(Math.max(Math.floor(attempts), 1), RETRY_DELAYS_MIN.length) - 1;
  return RETRY_DELAYS_MIN[index];
}

export function isExhausted(attempts: number): boolean {
  return attempts >= MAX_ATTEMPTS;
}
