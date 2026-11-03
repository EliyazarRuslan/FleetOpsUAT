import { VendorApiError } from '@/lib/vendorPortal/client';

const FALLBACK = 'Sign in failed. Try again.';

/** Whole minutes, never "0 min" — a 20-second wait still reads as "1 min". */
export function minutesFrom(seconds: number | undefined): number {
  if (seconds === undefined || !Number.isFinite(seconds)) return 1;
  return Math.max(1, Math.ceil(seconds / 60));
}

/**
 * Text for a failed sign-in or password change. 401/400/423 keep the server's
 * own wording (generic credentials text; "Account locked — try again after
 * HH:mm"); 429 is phrased from Retry-After.
 */
export function authErrorMessage(error: unknown): string {
  if (!(error instanceof VendorApiError)) return FALLBACK;
  if (error.status === 429) {
    return `Too many attempts — try again in ${minutesFrom(error.retryAfterSeconds)} min`;
  }
  return error.message || FALLBACK;
}
