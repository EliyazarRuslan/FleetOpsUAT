/** Ask the worker to replay the queue when connectivity returns, even if the tab is gone (Chrome Android). Advisory: unsupported → false. */
export const BACKGROUND_SYNC_TAG = 'fleetops-flush';

interface SyncManagerLike { register(tag: string): Promise<void> }

export async function requestBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false;
  try {
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & { sync?: SyncManagerLike };
    if (!reg.sync) return false;
    await reg.sync.register(BACKGROUND_SYNC_TAG);
    return true;
  } catch (err) {
    console.warn('[offline] background sync registration failed', err);
    return false;
  }
}
