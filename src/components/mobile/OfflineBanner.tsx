'use client';

/**
 * Slim connectivity banner for the mobile shell (Module G).
 *
 * See `offline-banner/bannerState.ts` for the three-state (amber / attention
 * / synced) explanation. Sits in flow at the top of the mobile shell so field
 * staff always know whether their submissions have landed.
 */

import { usePathname } from 'next/navigation';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { amberLabel, deriveBannerState } from './offline-banner/bannerState';
import { useSyncedFlash } from './offline-banner/useSyncedFlash';
import { useBannerActions } from './offline-banner/useBannerActions';
import { AmberBar, AttentionBar, SyncedBar } from './offline-banner/bars';

export default function OfflineBanner() {
  const pathname = usePathname();
  const { online, pending, failed, flush } = useOfflineQueue();
  const activePending = Math.max(0, pending - failed);
  const showSynced = useSyncedFlash(activePending, online);
  const { busy, onRetry } = useBannerActions(flush);

  const state = deriveBannerState({
    online,
    pending,
    failed,
    showSynced,
    onSyncPage: pathname?.startsWith('/m/sync') ?? false,
  });

  switch (state) {
    case 'hidden':
      return null;
    case 'amber':
      return (
        <AmberBar
          label={amberLabel({ online, pending, failed })}
          pending={pending}
          online={online}
          busy={busy}
          onRetry={onRetry}
        />
      );
    case 'attention':
      return <AttentionBar failed={failed} />;
    case 'synced':
      return <SyncedBar />;
  }
}
