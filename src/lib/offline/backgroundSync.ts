/** Ask the worker to replay the queue when connectivity returns, even if the tab is gone (Chrome Android). Advisory: unsupported → false. */
export const BACKGROUND_SYNC_TAG = 'fleetops-flush';

interface SyncManagerLike { register(tag: string): Promise<void> }

export async function requestBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false;
  try {
    // `.ready` NEVER settles when no service worker is registered for this
    // page at all — which is every dev session (`ServiceWorkerRegister`
    // only registers in production) — so it would hang this call forever
    // rather than resolving false. `getRegistration()` resolves immediately
    // either way.
    const reg = (await navigator.serviceWorker.getRegistration()) as
      | (ServiceWorkerRegistration & { sync?: SyncManagerLike })
      | undefined;
    if (!reg?.sync) return false;
    await reg.sync.register(BACKGROUND_SYNC_TAG);
    return true;
  } catch (err) {
    console.warn('[offline] background sync registration failed', err);
    return false;
  }
}
