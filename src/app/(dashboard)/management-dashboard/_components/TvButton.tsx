'use client';

import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { buildDashUrl, type DashState } from '../_lib/dashUrl';

interface TvButtonProps {
  state: DashState;
}

/**
 * Enters wallboard mode by flipping `tv` in the URL, so the kiosk is a
 * shareable link (and browser back leaves it) rather than hidden local state.
 */
export default function TvButton({ state }: TvButtonProps) {
  const router = useRouter();

  return (
    <Button
      variant="command"
      size="sm"
      onClick={() => {
        // Fullscreen must start inside a user gesture; the kiosk wrapper mounts
        // after navigation, so ask for the document here and let it inherit.
        if (document.fullscreenEnabled && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch((error: unknown) => {
            console.warn('[management-dashboard] fullscreen refused, TV mode will use the overlay', error);
          });
        }
        router.replace(buildDashUrl({ ...state, tv: true }));
      }}
      icon={
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 20.25h12m-7.5-3v3m3-3v3M3.75 5.25h16.5a.75.75 0 01.75.75v10.5a.75.75 0 01-.75.75H3.75a.75.75 0 01-.75-.75V6a.75.75 0 01.75-.75z" />
        </svg>
      }
    >
      TV mode
    </Button>
  );
}
