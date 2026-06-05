'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client; metadata lives in layout.tsx
// react-doctor-disable-next-line react-doctor/no-giant-component -- sandbox preview page

import { useState } from 'react';
import VariantA from './_variants/VariantA';
import VariantB from './_variants/VariantB';
import VariantC from './_variants/VariantC';

type Screen = 'recoveries' | 'vouchers' | 'customer-charges';
type Variant = 'A' | 'B' | 'C';

const SCREENS: { id: Screen; label: string }[] = [
  { id: 'recoveries', label: 'Recoveries' },
  { id: 'vouchers', label: 'Vouchers' },
  { id: 'customer-charges', label: 'Customer Charges' },
];

const VARIANT_META: Record<Variant, { name: string; tagline: string; tint: string }> = {
  A: { name: 'Editorial', tagline: 'Typographic. Generous whitespace. Hairline rules.', tint: 'from-amber-100/40 to-white' },
  B: { name: 'Neo-Brutalist', tagline: 'Hard borders. Block numbers. Mono everything.', tint: 'from-zinc-100 to-amber-50' },
  C: { name: 'Liquid Glass', tagline: 'Translucent layers. Vibrant gradients. iOS 26.', tint: 'from-rose-100/40 via-amber-50/40 to-blue-100/40' },
};

function PhoneFrame({ variant, screen, focused, onFocus }: {
  variant: Variant;
  screen: Screen;
  focused: boolean;
  onFocus: () => void;
}) {
  const meta = VARIANT_META[variant];
  const VariantComponent = variant === 'A' ? VariantA : variant === 'B' ? VariantB : VariantC;

  return (
    <div className={`flex flex-col items-center transition-transform ${focused ? 'scale-[1.02]' : 'scale-100'}`}>
      <div className="mb-4 text-center">
        <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Variant {variant}</p>
        <h2 className="font-serif text-2xl text-neutral-900">{meta.name}</h2>
        <p className="text-xs text-neutral-500 mt-1 max-w-[280px]">{meta.tagline}</p>
      </div>

      <button
        type="button"
        onClick={onFocus}
        aria-pressed={focused}
        className={`relative block rounded-[44px] p-3 transition-shadow ${
          focused
            ? 'bg-neutral-900 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-2 ring-amber-300'
            : 'bg-neutral-800 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.4)]'
        }`}
      >
        <div className="relative h-[844px] w-[390px] overflow-hidden rounded-[34px] bg-white">
          {/* dynamic island */}
          <div className="pointer-events-none absolute left-1/2 top-2 z-50 h-7 w-28 -translate-x-1/2 rounded-full bg-black" />

          <div className="absolute inset-0 overflow-y-auto">
            <VariantComponent screen={screen} />
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={onFocus}
        className="mt-4 text-xs text-neutral-500 hover:text-neutral-900"
      >
        {focused ? '◉ Focused' : 'Tap to focus'}
      </button>
    </div>
  );
}

export default function MobileDesignPreviewPage() {
  const [screen, setScreen] = useState<Screen>('recoveries');
  const [focused, setFocused] = useState<Variant | null>(null);

  return (
    <div className="min-h-screen bg-gradient-to-b from-neutral-50 via-amber-50/30 to-neutral-100">
      <header className="sticky top-0 z-40 border-b border-neutral-200/60 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-6 px-6 py-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] text-neutral-500">Design Preview</p>
            <h1 className="font-serif text-xl text-neutral-900">FleetOps Mobile — Direction Comparison</h1>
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

          <p className="text-xs text-neutral-500 hidden lg:block">Click a phone to focus · Choose direction below</p>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-6 py-12">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
          {(['A', 'B', 'C'] as Variant[]).map((v) => (
            <PhoneFrame
              key={v}
              variant={v}
              screen={screen}
              focused={focused === v}
              onFocus={() => setFocused(focused === v ? null : v)}
            />
          ))}
        </div>

        <section className="mt-16 rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm">
          <h3 className="font-serif text-lg text-neutral-900">Pick your direction</h3>
          <p className="mt-1 text-sm text-neutral-600">
            All three render the same data with the same Goldbell palette. Pick the one that should drive the native Compose port.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {(['A', 'B', 'C'] as Variant[]).map((v) => {
              const meta = VARIANT_META[v];
              return (
                <div
                  key={v}
                  className={`rounded-xl border p-4 transition ${
                    focused === v
                      ? 'border-amber-400 bg-amber-50/50 shadow-sm'
                      : 'border-neutral-200 bg-white'
                  }`}
                >
                  <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Variant {v}</p>
                  <p className="font-serif text-lg text-neutral-900">{meta.name}</p>
                  <p className="mt-1 text-xs text-neutral-600">{meta.tagline}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
