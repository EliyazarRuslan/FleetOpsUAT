/**
 * Mirror of the mobile JWT for the service worker (Module G — phase 2b).
 * A worker cannot read localStorage; Background Sync replays need the bearer
 * token, so `setMobileToken`/`clearMobileToken` keep this IndexedDB copy in
 * step. Same DB/store as the persisted query cache (`fleetops-query-cache`/`kv`).
 */
import { idbStorage } from '@/lib/offline/idbStorage';

export const MIRRORED_TOKEN_KEY = 'fleetops_mobile_token';

export function mirrorToken(token: string): Promise<void> {
  return idbStorage.setItem(MIRRORED_TOKEN_KEY, token);
}

export function clearMirroredToken(): Promise<void> {
  return idbStorage.removeItem(MIRRORED_TOKEN_KEY);
}
