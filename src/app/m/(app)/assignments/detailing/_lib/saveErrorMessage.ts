import { MobileApiError } from '@/lib/mobile/client';

/** Why a dashboard check was not saved, in words fit to show. */
export function saveErrorMessage(err: unknown): string {
  return err instanceof MobileApiError ? err.message : 'Could not save the dashboard check. Please try again.';
}
