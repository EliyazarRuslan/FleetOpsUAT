'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in parent layout
// react-doctor-disable-next-line react-doctor/no-giant-component -- sandbox preview

import { useState } from 'react';
import Link from 'next/link';
import VariantC from '../_variants/VariantC';

type Screen = 'recoveries' | 'vouchers' | 'customer-charges';

const SCREENS: { id: Screen; label: string }[] = [
  { id: 'recoveries', label: 'Recoveries' },
  { id: 'vouchers', label: 'Vouchers' },
  { id: 'customer-charges', label: 'Customer Charges' },
];

function AndroidStatusBar() {
  return (
    <div className="relative z-30 flex h-9 items-center justify-between bg-transparent px-5 text-[13px] font-medium text-[#111213]">
      <span style={{ fontFamily: 'Roboto, system-ui, sans-serif' }}>9:41</span>
      <div className="flex items-center gap-1.5">
        {/* signal */}
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M2 22h20V2L2 22z" />
        </svg>
        {/* wifi */}
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 21l3.5-4.5a4 4 0 00-7 0L12 21zM4 9l2 2a8 8 0 0112 0l2-2A11 11 0 004 9zm4 4l2 2a4 4 0 014 0l2-2a7 7 0 00-8 0z" />
        </svg>
        {/* battery */}
        <svg className="h-3 w-5" viewBox="0 0 24 12" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="1" y="2" width="20" height="8" rx="1.5" />
          <rect x="22" y="4.5" width="1.5" height="3" fill="currentColor" stroke="none" />
          <rect x="2.5" y="3.5" width="14" height="5" fill="currentColor" stroke="none" />
        </svg>
      </div>
    </div>
  );
}

function AndroidGestureBar() {
  return (
    <div className="relative z-30 flex h-6 items-center justify-center">
      <div className="h-1 w-32 rounded-full bg-[#111213]/30" />
    </div>
  );
}

function AndroidPhoneFrame({ screen }: { screen: Screen }) {
  return (
    <div className="relative">
      {/* Outer phone bezel — Pixel-ish */}
      <div className="relative rounded-[40px] bg-[#0a0a0a] p-[6px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-black/40">
        {/* Inner screen container 412 × 915 (Pixel 8 logical px) — but we use 390×844 to match VariantC */}
        <div className="relative h-[844px] w-[390px] overflow-hidden rounded-[34px] bg-white">
          {/* Punch-hole camera */}
          <div className="pointer-events-none absolute left-1/2 top-2.5 z-40 h-3 w-3 -translate-x-1/2 rounded-full bg-black" />

          {/* Compose 3-layer chrome: status bar (transparent over content) → content → gesture bar */}
          <div className="absolute inset-0 flex flex-col">
            <AndroidStatusBar />
            <div className="relative flex-1 overflow-hidden">
              <div className="absolute inset-0 overflow-y-auto">
                <VariantC screen={screen} chrome="android" />
              </div>
            </div>
            <AndroidGestureBar />
          </div>
        </div>
      </div>

      {/* Device caption */}
      <p className="mt-4 text-center text-xs text-neutral-500">
        Android · Pixel 8 viewport · Roboto · Material You status bar + gesture nav
      </p>
    </div>
  );
}

export default function AndroidMobilePreviewPage() {
  const [screen, setScreen] = useState<Screen>('recoveries');

  return (
    <div className="min-h-screen bg-gradient-to-b from-neutral-50 via-amber-50/30 to-neutral-100">
      <header className="sticky top-0 z-40 border-b border-neutral-200/60 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-6 px-6 py-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] text-neutral-500">Design Preview</p>
            <h1 className="font-serif text-xl text-neutral-900">Variant C · Android Shell</h1>
          </div>

          <nav className="flex items-center gap-2 rounded-full border border-neutral-200 bg-white p-1 shadow-sm">
            {SCREENS.map((s) => {
              const active = screen === s.id;
              return (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => setScreen(s.id)}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                    active ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-50'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>

          <Link
            href="/design-preview/mobile"
            className="text-xs text-neutral-500 hover:text-neutral-900"
          >
            ← All variants
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[900px] px-6 py-16">
        <div className="flex justify-center">
          <AndroidPhoneFrame screen={screen} />
        </div>

        <section className="mt-16 rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm">
          <h3 className="font-serif text-lg text-neutral-900">What this preview shows</h3>
          <p className="mt-2 text-sm text-neutral-600">
            Variant C wrapped in an Android phone shell — Pixel-style rounded bezel,
            punch-hole camera, Material You translucent status bar, and bottom gesture
            navigation pill. Font stack switched to Roboto / Noto Sans to match
            Android system rendering.
          </p>
          <p className="mt-3 text-xs text-neutral-500">
            This is HTML in a phone-shaped div — not a real Android render. Confirms
            visual direction before the Compose port. Real port lives in
            <code className="mx-1 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px]">
              mobile/app/src/main/java/com/goldbell/fleetops/ui/glass/
            </code>
            and will use Material3 + Compose BOM.
          </p>
        </section>
      </main>
    </div>
  );
}
