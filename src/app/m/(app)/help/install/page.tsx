'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import MobileButton from '@/components/mobile/kit/MobileButton';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import AlertsCard from '@/components/mobile/notifications/AlertsCard';
import { useNotifications } from '@/components/mobile/notifications/useNotifications';
import { detectPlatform, isStandalone } from '@/lib/mobile/pushClient';
import GuideShell from '../_components/GuideShell';
import StepList from '../_components/StepList';
import { ALERT_STEPS, INSTALL_STEPS, type InstallPlatform } from '../_lib/guides';

/** Chrome's install prompt event (not in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const TABS = [
  { value: 'ios', label: 'iPhone' },
  { value: 'android', label: 'Android' },
] as const;

const noSubscribe = () => () => undefined;
const platformSnapshot = (): InstallPlatform => (detectPlatform(navigator.userAgent) === 'android' ? 'android' : 'ios');

/**
 * A drawn phone with the button to look for pulsing: Safari's Share button
 * (bottom bar) on iPhone, Chrome's ⋮ menu (top right) on Android.
 */
function PhoneHint({ platform }: { platform: InstallPlatform }) {
  return (
    <div className="phone-hint mx-auto w-40 rounded-[1.5rem] border-4 p-1.5" aria-hidden>
      <div className="relative flex h-56 flex-col overflow-hidden rounded-[1.1rem] bg-[var(--color-cream)]">
        <div className="flex h-8 items-center justify-between border-b border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] px-2">
          <span className="h-2 w-16 rounded-full bg-[var(--color-neutral-100)]" />
          {platform === 'android' && <span className="phone-hint-target grid size-6 place-items-center rounded-full text-sm font-bold text-charcoal">⋮</span>}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-2">
          <span className="h-3 w-3/4 rounded bg-[var(--color-neutral-100)]" />
          <span className="h-3 w-1/2 rounded bg-[var(--color-neutral-100)]" />
          <span className="mt-2 h-12 rounded bg-[var(--color-surface-raised)]" />
          <span className="h-12 rounded bg-[var(--color-surface-raised)]" />
        </div>
        {platform === 'ios' && (
          <div className="flex h-9 items-center justify-around border-t border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] text-neutral-400">
            <span className="text-xs">‹</span>
            <span className="text-xs">›</span>
            <span className="phone-hint-target grid size-7 place-items-center rounded-full text-charcoal">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 8.25H7.5a2.25 2.25 0 0 0-2.25 2.25v9a2.25 2.25 0 0 0 2.25 2.25h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15" />
              </svg>
            </span>
            <span className="text-xs">□</span>
            <span className="text-xs">⧉</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Help → Put FleetOps on your Home Screen (+ turn on job alerts). */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function InstallGuidePage() {
  const detected = useSyncExternalStore<InstallPlatform>(noSubscribe, platformSnapshot, () => 'ios');
  const standalone = useSyncExternalStore(noSubscribe, isStandalone, () => false);
  const [picked, setPicked] = useState<InstallPlatform | null>(null);
  const platform = picked ?? detected;
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const { data } = useNotifications();

  // Android Chrome: offer its own one-tap install instead of the menu steps.
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const installNow = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    setInstallEvent(null);
    if (choice.outcome === 'accepted') setInstalled(true);
  };

  return (
    <GuideShell title="Home Screen & alerts" subtitle="About a minute. Do it once per phone.">
      {standalone || installed ? (
        <section className="alerts-card alerts-card-on rounded-mobile-card border px-4 py-4">
          <p className="text-mobile-body font-semibold text-charcoal">FleetOps is on your Home Screen ✓</p>
          <p className="text-mobile-support text-neutral-600">
            {installed ? 'Open it from the new gold bell icon, then turn on job alerts below.' : 'You are using the app. Now turn on job alerts below.'}
          </p>
        </section>
      ) : (
        <section aria-labelledby="install-h" className="mobile-card flex flex-col gap-4 px-4 py-4">
          <h2 id="install-h" className="text-mobile-title font-semibold text-charcoal">1. Add FleetOps to your Home Screen</h2>
          <SegmentedTabs options={TABS} value={platform} onChange={setPicked} label="Your phone" />
          {platform === 'android' && installEvent && (
            <div className="flex flex-col gap-2">
              <MobileButton className="w-full" onClick={() => void installNow()}>Install FleetOps now</MobileButton>
              <p className="text-center text-mobile-label text-neutral-500">One tap — or follow the steps below.</p>
            </div>
          )}
          <PhoneHint platform={platform} />
          <StepList steps={INSTALL_STEPS[platform]} />
        </section>
      )}

      <section id="alerts" aria-labelledby="alerts-h" className="mobile-card flex scroll-mt-20 flex-col gap-4 px-4 py-4">
        <h2 id="alerts-h" className="text-mobile-title font-semibold text-charcoal">2. Turn on job alerts</h2>
        <StepList steps={ALERT_STEPS} />
        <AlertsCard
          serverConfigured={data?.push.configured ?? false}
          publicKey={data?.push.publicKey ?? null}
          onNavigate={() => undefined}
        />
      </section>
    </GuideShell>
  );
}
