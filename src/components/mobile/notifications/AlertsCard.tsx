'use client';

import Link from 'next/link';
import MobileButton from '@/components/mobile/kit/MobileButton';
import { alertsCardState } from './notificationModel';
import { useAlertsSwitch } from './useAlertsSwitch';

interface AlertsCardProps {
  serverConfigured: boolean;
  publicKey: string | null;
  /** Close the sheet before following a guide link. */
  onNavigate: () => void;
}

function BellWave() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
      <path strokeLinecap="round" d="M3 6.5c.6-1.5 1.5-2.7 2.6-3.6M21 6.5c-.6-1.5-1.5-2.7-2.6-3.6" />
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

const GUIDE = '/m/help/install';

/**
 * Top of the bell sheet: the one switch that matters — "Turn on job alerts" —
 * shaped by what this phone can do (iPhone in Safari must add FleetOps to the
 * Home Screen first; a phone that said "Don't allow" must change it in
 * Settings). Turning alerts on sends a test alert straight away.
 */
export default function AlertsCard({ serverConfigured, publicKey, onNavigate }: AlertsCardProps) {
  const sw = useAlertsSwitch(serverConfigured ? publicKey : null);
  const state = alertsCardState({ serverConfigured, readiness: sw.readiness, onForThisPhone: sw.on });

  if (state === 'server-off') {
    return (
      <p className="rounded-mobile-card border border-[var(--mobile-hairline)] bg-[var(--color-muted-bg)] px-4 py-3 text-mobile-support text-neutral-600">
        Phone alerts are not switched on for this server yet. New jobs still show here.
      </p>
    );
  }

  const guideLink = (label: string) => (
    <Link href={GUIDE} onClick={onNavigate} className="interactive inline-flex min-h-11 items-center font-semibold text-[var(--color-primary-accessible)] underline underline-offset-4">
      {label}
    </Link>
  );

  if (state === 'on') {
    return (
      <section aria-label="Job alerts" className="alerts-card alerts-card-on rounded-mobile-card border px-4 py-4">
        <div className="flex items-start gap-3">
          <span className="alerts-card-icon alerts-card-icon-on grid size-11 shrink-0 place-items-center rounded-full"><Check /></span>
          <div className="min-w-0">
            <p className="text-mobile-body font-semibold text-charcoal">Job alerts are on</p>
            <p className="text-mobile-support text-neutral-600">This phone will ping the moment a job is assigned to you.</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <MobileButton variant="secondary" size="chip" className="flex-1" onClick={sw.sendTest} loading={sw.testing}>Send a test alert</MobileButton>
          <MobileButton variant="secondary" size="chip" className="flex-1" onClick={sw.disable} loading={sw.busy}>Turn off</MobileButton>
        </div>
        {sw.message && <p role="status" className="mt-2 text-mobile-support text-neutral-700">{sw.message}</p>}
      </section>
    );
  }

  if (state === 'needs-install') {
    return (
      <section aria-label="Job alerts" className="alerts-card rounded-mobile-card border px-4 py-4">
        <div className="flex items-start gap-3">
          <span className="alerts-card-icon grid size-11 shrink-0 place-items-center rounded-full"><BellWave /></span>
          <div className="min-w-0">
            <p className="text-mobile-body font-semibold text-charcoal">Get job alerts on your iPhone</p>
            <p className="text-mobile-support text-neutral-600">
              iPhone only sends alerts to apps on the Home Screen. Add FleetOps there (30 seconds), open it from the new icon, then tap the bell again.
            </p>
            {guideLink('Show me how')}
          </div>
        </div>
      </section>
    );
  }

  if (state === 'blocked') {
    return (
      <section aria-label="Job alerts" className="rounded-mobile-card border border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] px-4 py-4">
        <p className="text-mobile-body font-semibold text-charcoal">Alerts are blocked on this phone</p>
        <p className="mt-1 text-mobile-support text-neutral-600">
          You chose “Don’t allow” earlier, so only your phone’s settings can turn them back on:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-mobile-support text-neutral-700">
          <li><strong>iPhone:</strong> Settings → Notifications → FleetOps → Allow Notifications.</li>
          <li><strong>Android:</strong> press and hold the FleetOps icon → App info → Notifications → On.</li>
        </ul>
        <p className="mt-2 text-mobile-support text-neutral-600">Then come back and tap the bell.</p>
      </section>
    );
  }

  if (state === 'unsupported') {
    return (
      <section aria-label="Job alerts" className="rounded-mobile-card border border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] px-4 py-4">
        <p className="text-mobile-body font-semibold text-charcoal">This browser can’t show job alerts</p>
        <p className="mt-1 text-mobile-support text-neutral-600">Open FleetOps in Chrome on Android, or add it to the Home Screen on iPhone.</p>
        {guideLink('How to add FleetOps to your phone')}
      </section>
    );
  }

  return (
    <section aria-label="Job alerts" className="alerts-card rounded-mobile-card border px-4 py-4">
      <div className="flex items-start gap-3">
        <span className="alerts-card-icon grid size-11 shrink-0 place-items-center rounded-full"><BellWave /></span>
        <div className="min-w-0">
          <p className="text-mobile-body font-semibold text-charcoal">Never miss a job</p>
          <p className="text-mobile-support text-neutral-600">Get a ping on this phone the moment a job is assigned to you — even when FleetOps is closed.</p>
        </div>
      </div>
      <MobileButton className="mt-3 w-full" onClick={sw.enable} loading={sw.busy || sw.checking} disabled={!publicKey}>
        Turn on job alerts
      </MobileButton>
      <p className="mt-2 text-mobile-label text-neutral-500">Your phone will ask — tap <strong>Allow</strong>.</p>
      {sw.message && <p role="status" className="mt-2 text-mobile-support text-neutral-700">{sw.message}</p>}
    </section>
  );
}
