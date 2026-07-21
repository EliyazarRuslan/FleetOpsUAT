'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; design-preview is a dev-only sandbox page; no SEO/social metadata needed

/**
 * Design direction preview for FleetOps Command Center.
 *
 * All variants use the official Goldbell brand palette extracted from
 * https://www.goldbell.com.sg/ theme CSS:
 *
 *   --gold          #F8B324   (primary)
 *   --gold-deep     #DCAE2C   (hover / accent)
 *   --ink-body      #323232
 *   --ink-heading   #333333
 *   --surface       #F5F5F5
 *   --divider       #E8E8E8
 *   --border-mid    #CCCCCC
 *   --alert         #B42318
 *   --canvas        #FFFFFF
 *   --black         #000000
 *
 * Route: /design-preview (no auth, added to proxy public list).
 */

import { useState } from 'react';
import {
  Archivo,
  Plus_Jakarta_Sans,
  Inter_Tight,
  IBM_Plex_Mono,
  Cormorant_Garamond,
  Inter,
  Space_Grotesk,
} from 'next/font/google';

const archivo = Archivo({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700', '800', '900'], variable: '--f-archivo', display: 'swap' });
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700', '800'], variable: '--f-jakarta', display: 'swap' });
const interTight = Inter_Tight({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700', '800'], variable: '--f-inter-tight', display: 'swap' });
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700'], variable: '--f-plex-mono', display: 'swap' });
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700'], variable: '--f-cormorant', display: 'swap' });
const inter = Inter({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700', '800'], variable: '--f-inter', display: 'swap' });
const spaceGrotesk = Space_Grotesk({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700'], variable: '--f-space', display: 'swap' });

// ── Brand palette (shared) ───────────────────────────────────
const BRAND = {
  gold: '#F8B324',
  goldDeep: '#DCAE2C',
  goldSoft: '#FDEBC2',
  ink: '#323232',
  inkHeading: '#333333',
  inkSoft: '#6B6B6B',
  surface: '#F5F5F5',
  divider: '#E8E8E8',
  borderMid: '#CCCCCC',
  alert: '#B42318',
  alertSoft: '#FEE4E2',
  canvas: '#FFFFFF',
  black: '#000000',
  dark: '#1A1A1A',
  dark2: '#232323',
  dark3: '#2D2D2D',
  // Status semantics derived (not from brand, but functional)
  ok: '#2F7D3A',
  okSoft: '#E8F5E9',
  warn: '#B7791F',
  info: '#1F5F8A',
};

type DirectionKey = 'classic' | 'dark' | 'editorial' | 'minimal';

interface Direction {
  key: DirectionKey;
  name: string;
  subtitle: string;
}

const DIRECTIONS: Direction[] = [
  { key: 'classic', name: '1 — Goldbell Classic', subtitle: 'On-brand light · matches marketing site' },
  { key: 'dark', name: '2 — Dark Command', subtitle: 'Night ops · gold on charcoal' },
  { key: 'editorial', name: '3 — Editorial', subtitle: 'Gold hero bands · serif display' },
  { key: 'minimal', name: '4 — Minimal', subtitle: 'Whitespace · tiny gold accents' },
];

// ── Mock data shared across all variants ────────────────────
const MOCK = {
  dateLabel: 'Wednesday · 22 Apr 2026',
  readyPct: 52,
  slots: [
    { key: '0930', label: '0930 · 1000', used: 6, max: 9 },
    { key: '1130', label: '1130 · 1200', used: 2, max: 9 },
    { key: '1330', label: '1330 · 1400', used: 1, max: 7 },
  ],
  jobs: [
    { vehicle: 'GBL6522J', company: 'JT International', scope: 'Servicing Month Due', pic: 'Sam', status: 'Pending' },
    { vehicle: 'SMW3697U', company: 'Satomas Pte Ltd', scope: 'Servicing', pic: 'Effendy', status: 'In Progress' },
    { vehicle: 'SPE1287B', company: 'Samsung SDS Asia', scope: '1st Servicing', pic: 'Kevin', status: 'Ready' },
  ],
  waitlist: [
    { vehicle: 'SNU4411X', company: 'PSA Marine', scope: 'Brake Pad' },
    { vehicle: 'SLW8821A', company: 'Sembcorp', scope: 'Tyre Rotation' },
  ],
  returns: [{ vehicle: 'PC8175X', company: 'Penta Ocean', status: 'Ready' }],
  breakdown: [{ vehicle: 'SNU8247B', company: 'Test User', urgency: 'URGENT', location: 'PIE near Adam Rd' }],
};

export default function DesignPreviewPage() {
  const [active, setActive] = useState<DirectionKey>('classic');

  return (
    <div
      className={`${archivo.variable} ${jakarta.variable} ${interTight.variable} ${plexMono.variable} ${cormorant.variable} ${inter.variable} ${spaceGrotesk.variable}`}
    >
      {/* ── Sticky tab switcher ── */}
      <div
        className="sticky top-0 z-50 flex items-center gap-2 overflow-x-auto border-b bg-white px-4 py-3 shadow-sm"
        style={{ fontFamily: 'var(--f-inter)', borderColor: BRAND.divider }}
      >
        <span
          className="mr-3 shrink-0 text-xs font-bold uppercase tracking-[0.15em]"
          style={{ color: BRAND.inkSoft }}
        >
          Goldbell · Direction
        </span>
        {DIRECTIONS.map((d) => (
          <button
            key={d.key}
            type="button"
            onClick={() => setActive(d.key)}
            className="shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
            style={
              active === d.key
                ? { borderColor: BRAND.gold, background: BRAND.gold, color: BRAND.black }
                : { borderColor: BRAND.borderMid, color: BRAND.ink, background: BRAND.canvas }
            }
          >
            {d.name}
          </button>
        ))}
        <span className="ml-auto hidden text-xs md:block" style={{ color: BRAND.inkSoft }}>
          Using brand hex: <b style={{ color: BRAND.goldDeep, fontFamily: 'var(--f-plex-mono)' }}>#F8B324</b>{' '}
          · <span style={{ fontFamily: 'var(--f-plex-mono)' }}>#323232</span>
        </span>
      </div>

      {active === 'classic' && <ClassicVariant />}
      {active === 'dark' && <DarkVariant />}
      {active === 'editorial' && <EditorialVariant />}
      {active === 'minimal' && <MinimalVariant />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// 1. GOLDBELL CLASSIC (brand-faithful light)
// ═══════════════════════════════════════════════════════════
function ClassicVariant() {
  return (
    <div style={{ background: BRAND.canvas, fontFamily: 'var(--f-jakarta)', color: BRAND.ink }} className="min-h-dvh">
      {/* Header — gold band under dark bar */}
      <header style={{ background: BRAND.dark }} className="text-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-8 py-4">
          <div className="flex items-center gap-3">
            <div
              style={{ background: BRAND.gold, color: BRAND.black }}
              className="flex size-9 items-center justify-center rounded-md text-sm font-black"
            >
              GB
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                Goldbell · Car Rental
              </p>
              <h1 style={{ fontFamily: 'var(--f-archivo)' }} className="text-xl font-semibold tracking-tight">
                Fleet Command Center
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-6 text-sm">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.2em] opacity-60">Today</p>
              <p style={{ fontFamily: 'var(--f-plex-mono)' }}>{MOCK.dateLabel}</p>
            </div>
            <div className="h-10 w-px bg-white/20" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.2em] opacity-60">Ready</p>
              <p style={{ color: BRAND.gold, fontFamily: 'var(--f-archivo)' }} className="text-2xl font-black leading-none">
                {MOCK.readyPct}%
              </p>
            </div>
          </div>
        </div>
        <div style={{ background: BRAND.gold }} className="h-1" />
      </header>

      <main className="mx-auto max-w-[1400px] space-y-8 p-8">
        {/* KPI — gold left-rule card */}
        <section>
          <h2
            className="mb-3 text-xs uppercase tracking-[0.25em]"
            style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-archivo)' }}
          >
            Capacity · Today
          </h2>
          <div className="grid grid-cols-3 gap-4">
            {MOCK.slots.map((s) => (
              <div
                key={s.key}
                style={{ background: BRAND.canvas, border: `1px solid ${BRAND.divider}` }}
                className="relative overflow-hidden p-5 transition-shadow hover:shadow-md"
              >
                <div style={{ background: BRAND.gold }} className="absolute left-0 top-0 h-full w-1" />
                <p className="text-[10px] uppercase tracking-[0.25em]" style={{ color: BRAND.inkSoft }}>
                  {s.label}
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span
                    style={{ fontFamily: 'var(--f-archivo)', color: BRAND.inkHeading }}
                    className="text-5xl font-black leading-none tabular-nums"
                  >
                    {s.used}
                  </span>
                  <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-lg">
                    / {s.max}
                  </span>
                </div>
                <div style={{ background: BRAND.divider }} className="mt-4 h-1.5 w-full overflow-hidden rounded-full">
                  <div
                    style={{ background: BRAND.gold, transform: `scaleX(${s.used / s.max})` }}
                    className="h-full w-full origin-left rounded-full transition-transform"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Slot section */}
        <section>
          <div
            style={{ background: BRAND.dark, color: BRAND.canvas, borderBottom: `3px solid ${BRAND.gold}` }}
            className="flex items-center justify-between rounded-t-md px-5 py-3"
          >
            <div className="flex items-center gap-3">
              <span style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }} className="text-xs font-bold">
                01
              </span>
              <h3 style={{ fontFamily: 'var(--f-archivo)' }} className="text-lg font-semibold tracking-tight">
                0930 · 1000
              </h3>
              <span style={{ color: BRAND.gold }} className="text-[10px] uppercase tracking-[0.3em]">
                Morning block
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span style={{ fontFamily: 'var(--f-plex-mono)' }} className="text-sm tabular-nums">
                <span style={{ color: BRAND.gold }}>6</span>
                <span className="mx-1 opacity-50">/</span>9
              </span>
              <CapacityPips used={6} max={9} fill={BRAND.gold} bgDim="rgba(255,255,255,0.18)" />
            </div>
          </div>

          <div
            style={{ border: `1px solid ${BRAND.divider}`, borderTop: 'none', background: BRAND.canvas }}
            className="rounded-b-md"
          >
            <table className="w-full" style={{ fontFamily: 'var(--f-plex-mono)' }}>
              <thead>
                <tr style={{ background: BRAND.surface, borderBottom: `1px solid ${BRAND.divider}` }}>
                  <Th>Vehicle</Th>
                  <Th>Company</Th>
                  <Th>Job scope</Th>
                  <Th>PIC</Th>
                  <Th align="right">Status</Th>
                </tr>
              </thead>
              <tbody>
                {MOCK.jobs.map((j, i) => (
                  <tr
                    key={j.vehicle}
                    className="group transition-colors hover:bg-[var(--hover)]"
                    style={
                      {
                        borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none',
                        ['--hover' as string]: BRAND.surface,
                      } as React.CSSProperties
                    }
                  >
                    <td className="relative px-5 py-3 text-sm font-semibold" style={{ color: BRAND.inkHeading }}>
                      <span
                        style={{ background: BRAND.gold }}
                        className="absolute left-0 top-2 bottom-2 w-[3px] opacity-0 transition-opacity group-hover:opacity-100"
                      />
                      {j.vehicle}
                    </td>
                    <td style={{ fontFamily: 'var(--f-jakarta)' }} className="px-5 py-3 text-sm">
                      {j.company}
                    </td>
                    <td style={{ fontFamily: 'var(--f-jakarta)', color: BRAND.inkSoft }} className="px-5 py-3 text-sm">
                      {j.scope}
                    </td>
                    <td className="px-5 py-3 text-sm">{j.pic}</td>
                    <td className="px-5 py-3 text-right">
                      <StatusPill status={j.status} variant="classic" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-4">
          <BacklogCard variant="classic" tone="amber" title="Wait List" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="classic" tone="green" title="Returns" subtitle="Vehicles coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="classic" tone="red" title="Breakdown" subtitle="Unscheduled · needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// 2. DARK COMMAND
// ═══════════════════════════════════════════════════════════
function DarkVariant() {
  return (
    <div style={{ background: BRAND.dark, fontFamily: 'var(--f-inter-tight)', color: '#E4E4E4' }} className="min-h-dvh">
      <header style={{ borderBottom: `1px solid ${BRAND.dark3}` }} className="px-8 py-5">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              style={{ background: BRAND.gold, color: BRAND.black }}
              className="flex size-9 items-center justify-center rounded-sm text-sm font-black"
            >
              GB
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                Goldbell · 24/7 Ops
              </p>
              <h1 style={{ fontFamily: 'var(--f-archivo)' }} className="text-xl font-semibold tracking-tight text-white">
                Fleet Command
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: BRAND.inkSoft }}>
                Shift
              </p>
              <p style={{ fontFamily: 'var(--f-plex-mono)' }} className="text-sm text-white">
                {MOCK.dateLabel}
              </p>
            </div>
            <div className="h-10 w-px" style={{ background: BRAND.dark3 }} />
            <div className="flex items-center gap-2">
              <span className="size-2 animate-pulse rounded-full" style={{ background: BRAND.gold }} />
              <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.gold }} className="text-2xl font-black tabular-nums">
                {MOCK.readyPct}%
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-6 p-8">
        {/* KPI */}
        <section className="grid grid-cols-3 gap-3">
          {MOCK.slots.map((s) => (
            <div
              key={s.key}
              style={{ background: BRAND.dark2, border: `1px solid ${BRAND.dark3}` }}
              className="p-5"
            >
              <div className="flex items-center justify-between">
                <p className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                  {s.label}
                </p>
                <span
                  style={{ background: 'rgba(248,179,36,0.15)', color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }}
                  className="rounded-sm px-2 py-0.5 text-[10px] font-bold"
                >
                  LIVE
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span
                  style={{ fontFamily: 'var(--f-archivo)', color: '#FFFFFF' }}
                  className="text-5xl font-black leading-none tabular-nums"
                >
                  {s.used}
                </span>
                <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-xl">
                  / {s.max}
                </span>
              </div>
              <div className="mt-3 flex gap-[3px]">
                {Array.from({ length: s.max }).map((_, i) => (
                  <div
                    key={i}
                    className="h-2 flex-1"
                    style={{ background: i < s.used ? BRAND.gold : BRAND.dark3 }}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* Slot */}
        <section>
          <div
            style={{ background: BRAND.black, borderTop: `1px solid ${BRAND.gold}`, borderBottom: `1px solid ${BRAND.dark3}` }}
            className="flex items-center justify-between px-5 py-3"
          >
            <div className="flex items-center gap-3">
              <span style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }} className="text-xs font-bold">
                BLOCK · 01
              </span>
              <h3 style={{ fontFamily: 'var(--f-archivo)' }} className="text-lg font-semibold tracking-tight text-white">
                0930 to 1000
              </h3>
            </div>
            <CapacityPips used={6} max={9} fill={BRAND.gold} bgDim={BRAND.dark3} />
          </div>
          <table className="w-full" style={{ background: BRAND.dark2, fontFamily: 'var(--f-plex-mono)' }}>
            <thead>
              <tr style={{ background: BRAND.black, borderBottom: `1px solid ${BRAND.dark3}` }}>
                <Th dark>Vehicle</Th>
                <Th dark>Company</Th>
                <Th dark>Job scope</Th>
                <Th dark>PIC</Th>
                <Th dark align="right">Status</Th>
              </tr>
            </thead>
            <tbody>
              {MOCK.jobs.map((j, i) => (
                <tr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.dark3}` : 'none' }}
                >
                  <td className="px-5 py-3 text-sm font-semibold text-white">{j.vehicle}</td>
                  <td style={{ fontFamily: 'var(--f-inter-tight)' }} className="px-5 py-3 text-sm">
                    {j.company}
                  </td>
                  <td
                    style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkSoft }}
                    className="px-5 py-3 text-sm"
                  >
                    {j.scope}
                  </td>
                  <td className="px-5 py-3 text-sm">{j.pic}</td>
                  <td className="px-5 py-3 text-right">
                    <StatusPill status={j.status} variant="dark" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-3">
          <BacklogCard variant="dark" tone="amber" title="Wait List" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="dark" tone="green" title="Returns" subtitle="Coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="dark" tone="red" title="Breakdown" subtitle="Needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// 3. EDITORIAL (gold hero band, serif display)
// ═══════════════════════════════════════════════════════════
function EditorialVariant() {
  return (
    <div style={{ background: BRAND.canvas, fontFamily: 'var(--f-jakarta)', color: BRAND.ink }} className="min-h-dvh">
      {/* Hero band in gold */}
      <header style={{ background: BRAND.gold, color: BRAND.black }}>
        <div className="mx-auto max-w-[1400px] px-10 py-12">
          <div className="flex items-end justify-between">
            <div>
              <p style={{ fontFamily: 'var(--f-plex-mono)' }} className="text-[10px] uppercase tracking-[0.4em]">
                Goldbell · Est. 1980 · Singapore
              </p>
              <h1
                style={{ fontFamily: 'var(--f-cormorant)' }}
                className="mt-2 text-7xl font-light italic leading-none tracking-tight"
              >
                Command Center
              </h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed" style={{ color: BRAND.inkHeading }}>
                Daily detailing operations: {MOCK.dateLabel}. {MOCK.readyPct}% of today&rsquo;s fleet ready for delivery.
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.3em]">Ready</p>
              <p style={{ fontFamily: 'var(--f-cormorant)' }} className="text-8xl font-light leading-none">
                {MOCK.readyPct}<span className="opacity-50">%</span>
              </p>
            </div>
          </div>
        </div>
        <div style={{ background: BRAND.black }} className="h-1" />
      </header>

      <main className="mx-auto max-w-[1400px] space-y-16 px-10 py-14">
        {/* KPI as editorial columns */}
        <section className="grid grid-cols-3 gap-12">
          {MOCK.slots.map((s, idx) => (
            <div key={s.key}>
              <div className="flex items-baseline justify-between">
                <span
                  style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }}
                  className="text-xs uppercase tracking-[0.3em]"
                >
                  Volume {String(idx + 1).padStart(2, '0')}
                </span>
                <span
                  style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }}
                  className="text-xs"
                >
                  {s.label}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <span
                  style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }}
                  className="text-7xl font-light leading-none tabular-nums"
                >
                  {s.used}
                </span>
                <span
                  style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkSoft }}
                  className="text-2xl font-light italic"
                >
                  of {s.max}
                </span>
              </div>
              <div style={{ background: BRAND.black }} className="mt-6 h-px w-full" />
              <div style={{ background: BRAND.divider }} className="mt-2 h-[2px] w-full">
                <div style={{ background: BRAND.gold, width: `${(s.used / s.max) * 100}%` }} className="h-full" />
              </div>
            </div>
          ))}
        </section>

        {/* Slot */}
        <section>
          <div className="mb-6 flex items-baseline justify-between border-b-2 pb-4" style={{ borderColor: BRAND.black }}>
            <div className="flex items-baseline gap-6">
              <span
                style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }}
                className="text-sm uppercase tracking-[0.3em]"
              >
                I.
              </span>
              <h2 style={{ fontFamily: 'var(--f-cormorant)' }} className="text-5xl font-light italic">
                Morning slot: 0930
              </h2>
            </div>
            <span style={{ fontFamily: 'var(--f-plex-mono)' }} className="text-sm tabular-nums">
              <span style={{ color: BRAND.goldDeep }}>6</span> / 9
            </span>
          </div>

          <table className="w-full">
            <thead>
              <tr>
                <Th editorial>Vehicle</Th>
                <Th editorial>Company</Th>
                <Th editorial>Job scope</Th>
                <Th editorial>PIC</Th>
                <Th editorial align="right">Status</Th>
              </tr>
            </thead>
            <tbody>
              {MOCK.jobs.map((j, i) => (
                <tr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none' }}
                >
                  <td
                    style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }}
                    className="py-5 text-sm tabular-nums"
                  >
                    {j.vehicle}
                  </td>
                  <td
                    style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }}
                    className="py-5 text-xl font-light italic"
                  >
                    {j.company}
                  </td>
                  <td className="py-5 text-sm" style={{ color: BRAND.inkSoft }}>
                    {j.scope}
                  </td>
                  <td className="py-5 text-sm">{j.pic}</td>
                  <td className="py-5 text-right">
                    <StatusPill status={j.status} variant="editorial" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-10">
          <BacklogCard variant="editorial" tone="amber" title="Wait list" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="editorial" tone="green" title="Returns" subtitle="Vehicles coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="editorial" tone="red" title="Breakdown" subtitle="Needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// 4. MINIMAL (whitespace-heavy, tiny gold accents)
// ═══════════════════════════════════════════════════════════
function MinimalVariant() {
  return (
    <div style={{ background: BRAND.canvas, fontFamily: 'var(--f-inter)', color: BRAND.ink }} className="min-h-dvh">
      <header className="mx-auto max-w-[1400px] px-12 pt-12">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="size-1.5 rounded-full" style={{ background: BRAND.gold }} />
              <p style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
                Goldbell · Fleet Operations
              </p>
            </div>
            <h1
              style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
              className="mt-3 text-4xl font-semibold tracking-tight"
            >
              Command Center
            </h1>
          </div>
          <div className="text-right">
            <p style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
              {MOCK.dateLabel}
            </p>
            <div className="mt-2 flex items-baseline justify-end gap-2">
              <span
                style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                className="text-4xl font-bold tabular-nums"
              >
                {MOCK.readyPct}
              </span>
              <span style={{ color: BRAND.gold }} className="text-xl font-bold">
                %
              </span>
              <span style={{ color: BRAND.inkSoft }} className="text-xs uppercase tracking-[0.3em]">
                ready
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-14 px-12 pb-16 pt-12">
        {/* KPI row */}
        <section className="grid grid-cols-3 gap-10">
          {MOCK.slots.map((s) => (
            <div key={s.key}>
              <p style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
                {s.label}
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                  className="text-6xl font-bold leading-none tabular-nums"
                >
                  {s.used}
                </span>
                <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-lg">
                  / {s.max}
                </span>
              </div>
              <div style={{ background: BRAND.divider }} className="mt-5 h-px w-full">
                <div style={{ background: BRAND.gold, width: `${(s.used / s.max) * 100}%` }} className="h-px" />
              </div>
            </div>
          ))}
        </section>

        {/* Slot */}
        <section>
          <div className="mb-4 flex items-baseline justify-between">
            <div className="flex items-baseline gap-4">
              <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }} className="text-xs">
                01
              </span>
              <h2
                style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                className="text-2xl font-semibold tracking-tight"
              >
                0930 to 1000
              </h2>
            </div>
            <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-xs tabular-nums">
              6 / 9
            </span>
          </div>
          <div style={{ background: BRAND.divider }} className="h-px w-full" />

          <table className="w-full">
            <thead>
              <tr>
                <Th minimal>Vehicle</Th>
                <Th minimal>Company</Th>
                <Th minimal>Job scope</Th>
                <Th minimal>PIC</Th>
                <Th minimal align="right">Status</Th>
              </tr>
            </thead>
            <tbody>
              {MOCK.jobs.map((j, i) => (
                <tr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none' }}
                  className="group"
                >
                  <td
                    style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }}
                    className="relative py-4 text-sm font-semibold"
                  >
                    <span
                      style={{ background: BRAND.gold }}
                      className="absolute -left-4 top-1/2 size-1 -translate-y-1/2 rounded-full opacity-0 transition-opacity group-hover:opacity-100"
                    />
                    {j.vehicle}
                  </td>
                  <td className="py-4 text-sm">{j.company}</td>
                  <td style={{ color: BRAND.inkSoft }} className="py-4 text-sm">
                    {j.scope}
                  </td>
                  <td className="py-4 text-sm">{j.pic}</td>
                  <td className="py-4 text-right">
                    <StatusPill status={j.status} variant="minimal" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-10">
          <BacklogCard variant="minimal" tone="amber" title="Wait list" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="minimal" tone="green" title="Returns" subtitle="Vehicles coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="minimal" tone="red" title="Breakdown" subtitle="Needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Shared primitives
// ═══════════════════════════════════════════════════════════

function Th({
  children,
  align = 'left',
  dark,
  editorial,
  minimal,
}: {
  children: React.ReactNode;
  align?: 'left' | 'right';
  dark?: boolean;
  editorial?: boolean;
  minimal?: boolean;
}) {
  const base = 'text-[10px] uppercase tracking-[0.25em] py-3';
  if (dark) {
    return (
      <th
        className={`${base} text-left font-bold px-5 ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }}
      >
        {children}
      </th>
    );
  }
  if (editorial) {
    return (
      // react-doctor-disable-next-line react-doctor/no-wide-letter-spacing -- editorial design-preview table header; intentionally wide tracking on short italic label per editorial direction
      <th
        className={`${base} text-left font-medium italic ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.goldDeep, borderBottom: `1px solid ${BRAND.divider}`, paddingBottom: 12, paddingTop: 24, fontFamily: 'var(--f-cormorant)', fontSize: 13, letterSpacing: '0.15em' }}
      >
        {children}
      </th>
    );
  }
  if (minimal) {
    return (
      <th
        className={`${base} text-left font-semibold ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.inkSoft, paddingTop: 16, paddingBottom: 12 }}
      >
        {children}
      </th>
    );
  }
  return (
    <th
      className={`${base} text-left font-semibold px-5 ${align === 'right' ? 'text-right' : ''}`}
      style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-plex-mono)' }}
    >
      {children}
    </th>
  );
}

function CapacityPips({ used, max, fill, bgDim }: { used: number; max: number; fill: string; bgDim: string }) {
  return (
    <div className="flex gap-[3px]">
      {Array.from({ length: max }).map((_, i) => (
        <span key={i} className="h-3 w-1" style={{ background: i < used ? fill : bgDim }} />
      ))}
    </div>
  );
}

const CLASSIC_STATUS_MAP: Record<string, { bg: string; fg: string }> = {
  pending: { bg: BRAND.surface, fg: BRAND.inkSoft },
  'in progress': { bg: BRAND.gold, fg: BRAND.black },
  ready: { bg: BRAND.okSoft, fg: BRAND.ok },
};

const DARK_STATUS_MAP: Record<string, { bg: string; fg: string }> = {
  pending: { bg: BRAND.dark3, fg: '#BDBDBD' },
  'in progress': { bg: BRAND.gold, fg: BRAND.black },
  ready: { bg: 'rgba(47,125,58,0.18)', fg: '#4FAE5C' },
};

function StatusPill({ status, variant }: { status: string; variant: DirectionKey }) {
  const s = status.toLowerCase();

  if (variant === 'classic') {
    const c = CLASSIC_STATUS_MAP[s] ?? CLASSIC_STATUS_MAP.pending;
    return (
      <span
        style={{ background: c.bg, color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
        className="rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
      >
        {status}
      </span>
    );
  }

  if (variant === 'dark') {
    const c = DARK_STATUS_MAP[s] ?? DARK_STATUS_MAP.pending;
    return (
      <span
        style={{ background: c.bg, color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
        className="rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
      >
        {status}
      </span>
    );
  }

  if (variant === 'editorial') {
    return (
      <span
        style={{ color: s === 'ready' ? BRAND.ok : BRAND.goldDeep, fontFamily: 'var(--f-cormorant)' }}
        className="text-sm italic"
      >
        : {status}
      </span>
    );
  }

  // minimal
  const dotColor = s === 'ready' ? BRAND.ok : s === 'in progress' ? BRAND.gold : BRAND.borderMid;
  return (
    <span className="inline-flex items-center gap-2 text-xs" style={{ color: BRAND.ink }}>
      <span className="size-1.5 rounded-full" style={{ background: dotColor }} />
      {status}
    </span>
  );
}

function BacklogCard({
  variant,
  tone,
  title,
  subtitle,
  rows,
  emptyText,
}: {
  variant: DirectionKey;
  tone: 'red' | 'amber' | 'green';
  title: string;
  subtitle: string;
  rows: { vehicle: string; company: string }[];
  emptyText: string;
}) {
  const count = rows.length;

  const toneColor = (): { bg: string; fg: string; accent: string } => {
    if (variant === 'classic') {
      return {
        red: { bg: BRAND.alert, fg: BRAND.canvas, accent: BRAND.gold },
        amber: { bg: BRAND.gold, fg: BRAND.black, accent: BRAND.black },
        green: { bg: BRAND.ok, fg: BRAND.canvas, accent: BRAND.gold },
      }[tone];
    }
    if (variant === 'dark') {
      return {
        red: { bg: BRAND.alert, fg: BRAND.canvas, accent: BRAND.gold },
        amber: { bg: BRAND.gold, fg: BRAND.black, accent: BRAND.black },
        green: { bg: BRAND.dark3, fg: BRAND.gold, accent: BRAND.gold },
      }[tone];
    }
    if (variant === 'editorial') {
      return {
        red: { bg: 'transparent', fg: BRAND.alert, accent: BRAND.alert },
        amber: { bg: 'transparent', fg: BRAND.goldDeep, accent: BRAND.goldDeep },
        green: { bg: 'transparent', fg: BRAND.ok, accent: BRAND.ok },
      }[tone];
    }
    // minimal
    return {
      red: { bg: 'transparent', fg: BRAND.alert, accent: BRAND.alert },
      amber: { bg: 'transparent', fg: BRAND.goldDeep, accent: BRAND.gold },
      green: { bg: 'transparent', fg: BRAND.ok, accent: BRAND.ok },
    }[tone];
  };

  const c = toneColor();

  if (variant === 'editorial') {
    return (
      <article>
        <div className="flex items-baseline justify-between">
          <h3 style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }} className="text-3xl font-light italic">
            {title}
          </h3>
          <span style={{ fontFamily: 'var(--f-plex-mono)', color: c.fg }} className="text-sm tabular-nums">
            {count}
          </span>
        </div>
        <p style={{ color: BRAND.inkSoft }} className="text-xs">
          {subtitle}
        </p>
        <div style={{ background: c.accent }} className="my-3 h-px w-full" />
        {rows.length === 0 ? (
          <p style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-cormorant)' }} className="py-3 text-sm italic">
            {emptyText}
          </p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.vehicle} className="flex items-baseline justify-between">
                <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }} className="text-sm">
                  {r.vehicle}
                </span>
                <span style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkSoft }} className="text-sm italic">
                  {r.company}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    );
  }

  if (variant === 'minimal') {
    return (
      <article>
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <span className="size-1.5 rounded-full" style={{ background: c.accent }} />
            <h3 style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }} className="text-base font-semibold">
              {title}
            </h3>
          </div>
          <span
            style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }}
            className="text-xs tabular-nums"
          >
            {count}
          </span>
        </div>
        <p style={{ color: BRAND.inkSoft }} className="mt-0.5 text-xs">
          {subtitle}
        </p>
        <div style={{ background: BRAND.divider }} className="mt-3 h-px" />
        {rows.length === 0 ? (
          <p style={{ color: BRAND.inkSoft }} className="py-3 text-xs italic">
            {emptyText}
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {rows.map((r) => (
              <li key={r.vehicle} className="flex items-baseline justify-between py-1">
                <span style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }} className="text-xs">
                  {r.vehicle}
                </span>
                <span style={{ color: BRAND.inkSoft }} className="text-xs">
                  {r.company}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    );
  }

  // classic + dark: solid headed card
  return (
    <article
      style={{
        background: variant === 'dark' ? BRAND.dark2 : BRAND.canvas,
        border: variant === 'dark' ? `1px solid ${BRAND.dark3}` : `1px solid ${BRAND.divider}`,
      }}
      className="overflow-hidden rounded-md"
    >
      <div style={{ background: c.bg, color: c.fg }} className="flex items-center justify-between px-4 py-3">
        <div>
          <p style={{ fontFamily: 'var(--f-archivo)' }} className="text-sm font-extrabold tracking-tight">
            {title}
          </p>
          <p className="text-[11px] opacity-80">{subtitle}</p>
        </div>
        <span
          style={{ background: 'rgba(255,255,255,0.22)', color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
          className="rounded-sm px-2 py-0.5 text-xs font-bold tabular-nums"
        >
          {count}
        </span>
      </div>
      {rows.length === 0 ? (
        <p
          className="py-5 text-center text-xs italic"
          style={{ color: variant === 'dark' ? BRAND.inkSoft : BRAND.inkSoft }}
        >
          {emptyText}
        </p>
      ) : (
        <ul
          className="divide-y"
          style={{ borderColor: variant === 'dark' ? BRAND.dark3 : BRAND.divider, color: variant === 'dark' ? '#E4E4E4' : BRAND.ink }}
        >
          {rows.map((r, i) => (
            <li key={r.vehicle} className="px-4 py-2.5" style={{ borderTop: i === 0 ? 'none' : undefined }}>
              <p style={{ fontFamily: 'var(--f-plex-mono)' }} className="text-sm font-semibold">
                {r.vehicle}
              </p>
              <p className="text-[11px]" style={{ color: variant === 'dark' ? BRAND.inkSoft : BRAND.inkSoft }}>
                {r.company}
              </p>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
