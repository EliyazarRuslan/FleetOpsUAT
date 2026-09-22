/**
 * Mirror of the mobile JWT for the service worker (Module G — phase 2b).
 * A worker cannot read localStorage; Background Sync replays need the bearer
 * token, so `setMobileToken`/`clearMobileToken` keep this IndexedDB copy in
 * step. Same DB/store as the persisted query cache (`fleetops-query-cache`/`kv`).
 */
import { idbStorage } from '@/lib/offline/idbStorage';

export const MIRRORED_TOKEN_KEY = 'fleetops_mobile_token_v2';

// Serialize mirror changes so a delayed login write cannot resurrect a logged-out token.
let pending: Promise<void> = Promise.resolve();
function mirrorOperation(token: string | null): Promise<void> {
  pending = pending.catch((error) => console.error('[auth] previous session mirror failed', error)).then(async () => {
    // Retire old workers that do not understand queue ownership.
    await idbStorage.removeItem('fleetops_mobile_token');
    if (token) await idbStorage.setItem(MIRRORED_TOKEN_KEY, token);
    else await idbStorage.removeItem(MIRRORED_TOKEN_KEY);
  });
  return pending;
}

export function mirrorToken(token: string): Promise<void> {
  return mirrorOperation(token);
}

export function clearMirroredToken(): Promise<void> {
  return mirrorOperation(null);
}
