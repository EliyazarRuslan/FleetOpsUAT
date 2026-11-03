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
import { CspArticle, CspB, CspButton, CspDiv, CspH1, CspH2, CspH3, CspHeader, CspLi, CspP, CspSpan, CspTable, CspTd, CspTh, CspTr, CspUl } from '@/components/security/Csp';


// Design-preview only: font stacks are plain CSS so this showcase page never
// pulls Google Fonts at build time (that network dependency broke the Docker
// image build). The app's real self-hosted fonts stand in where they fit;
// the rest fall back to system faces unless installed locally.
const PREVIEW_FONT_VARS: React.CSSProperties = {
  ['--f-archivo' as string]: "'Archivo', var(--font-inter-tight), system-ui, sans-serif",
  ['--f-jakarta' as string]: "'Plus Jakarta Sans', var(--font-inter-tight), system-ui, sans-serif",
  ['--f-inter-tight' as string]: 'var(--font-inter-tight), system-ui, sans-serif',
  ['--f-plex-mono' as string]: "'IBM Plex Mono', var(--font-jetbrains-mono), ui-monospace, monospace",
  ['--f-cormorant' as string]: "'Cormorant Garamond', var(--font-fraunces), Georgia, serif",
  ['--f-inter' as string]: "'Inter', var(--font-inter-tight), system-ui, sans-serif",
  ['--f-space' as string]: "'Space Grotesk', var(--font-inter-tight), system-ui, sans-serif",
};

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
    <CspDiv
      style={PREVIEW_FONT_VARS}
    >
      {/* ── Sticky tab switcher ── */}
      <CspDiv
        className="sticky top-0 z-50 flex items-center gap-2 overflow-x-auto border-b bg-white px-4 py-3 shadow-sm"
        style={{ fontFamily: 'var(--f-inter)', borderColor: BRAND.divider }}
      >
        <CspSpan
          className="mr-3 shrink-0 text-xs font-bold uppercase tracking-[0.15em]"
          style={{ color: BRAND.inkSoft }}
        >
          Goldbell · Direction
        </CspSpan>
        {DIRECTIONS.map((d) => (
          <CspButton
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
          </CspButton>
        ))}
        <CspSpan className="ml-auto hidden text-xs md:block" style={{ color: BRAND.inkSoft }}>
          Using brand hex: <CspB style={{ color: BRAND.goldDeep, fontFamily: 'var(--f-plex-mono)' }}>#F8B324</CspB>{' '}
          · <span className="csp-static-5aab340ea068">#323232</span>
        </CspSpan>
      </CspDiv>

      {active === 'classic' && <ClassicVariant />}
      {active === 'dark' && <DarkVariant />}
      {active === 'editorial' && <EditorialVariant />}
      {active === 'minimal' && <MinimalVariant />}
    </CspDiv>
  );
}

// ═══════════════════════════════════════════════════════════
// 1. GOLDBELL CLASSIC (brand-faithful light)
// ═══════════════════════════════════════════════════════════
function ClassicVariant() {
  return (
    <CspDiv style={{ background: BRAND.canvas, fontFamily: 'var(--f-jakarta)', color: BRAND.ink }} className="min-h-dvh">
      {/* Header — gold band under dark bar */}
      <CspHeader style={{ background: BRAND.dark }} className="text-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-8 py-4">
          <div className="flex items-center gap-3">
            <CspDiv
              style={{ background: BRAND.gold, color: BRAND.black }}
              className="flex size-9 items-center justify-center rounded-md text-sm font-black"
            >
              GB
            </CspDiv>
            <div>
              <CspP className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                Goldbell · Car Rental
              </CspP>
              <h1  className="text-xl font-semibold tracking-tight csp-static-4f6e498a58bb">
                Fleet Command Center
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-6 text-sm">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.2em] opacity-60">Today</p>
              <p className="csp-static-5aab340ea068">{MOCK.dateLabel}</p>
            </div>
            <div className="h-10 w-px bg-white/20" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.2em] opacity-60">Ready</p>
              <CspP style={{ color: BRAND.gold, fontFamily: 'var(--f-archivo)' }} className="text-2xl font-black leading-none">
                {MOCK.readyPct}%
              </CspP>
            </div>
          </div>
        </div>
        <CspDiv style={{ background: BRAND.gold }} className="h-1" />
      </CspHeader>

      <main className="mx-auto max-w-[1400px] space-y-8 p-8">
        {/* KPI — gold left-rule card */}
        <section>
          <CspH2
            className="mb-3 text-xs uppercase tracking-[0.25em]"
            style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-archivo)' }}
          >
            Capacity · Today
          </CspH2>
          <div className="grid grid-cols-3 gap-4">
            {MOCK.slots.map((s) => (
              <CspDiv
                key={s.key}
                style={{ background: BRAND.canvas, border: `1px solid ${BRAND.divider}` }}
                className="relative overflow-hidden p-5 transition-shadow hover:shadow-md"
              >
                <CspDiv style={{ background: BRAND.gold }} className="absolute left-0 top-0 h-full w-1" />
                <CspP className="text-[10px] uppercase tracking-[0.25em]" style={{ color: BRAND.inkSoft }}>
                  {s.label}
                </CspP>
                <div className="mt-2 flex items-baseline gap-2">
                  <CspSpan
                    style={{ fontFamily: 'var(--f-archivo)', color: BRAND.inkHeading }}
                    className="text-5xl font-black leading-none tabular-nums"
                  >
                    {s.used}
                  </CspSpan>
                  <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-lg">
                    / {s.max}
                  </CspSpan>
                </div>
                <CspDiv style={{ background: BRAND.divider }} className="mt-4 h-1.5 w-full overflow-hidden rounded-full">
                  <CspDiv
                    style={{ background: BRAND.gold, transform: `scaleX(${s.used / s.max})` }}
                    className="h-full w-full origin-left rounded-full transition-transform"
                  />
                </CspDiv>
              </CspDiv>
            ))}
          </div>
        </section>

        {/* Slot section */}
        <section>
          <CspDiv
            style={{ background: BRAND.dark, color: BRAND.canvas, borderBottom: `3px solid ${BRAND.gold}` }}
            className="flex items-center justify-between rounded-t-md px-5 py-3"
          >
            <div className="flex items-center gap-3">
              <CspSpan style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }} className="text-xs font-bold">
                01
              </CspSpan>
              <h3  className="text-lg font-semibold tracking-tight csp-static-4f6e498a58bb">
                0930 · 1000
              </h3>
              <CspSpan style={{ color: BRAND.gold }} className="text-[10px] uppercase tracking-[0.3em]">
                Morning block
              </CspSpan>
            </div>
            <div className="flex items-center gap-3">
              <span  className="text-sm tabular-nums csp-static-5aab340ea068">
                <CspSpan style={{ color: BRAND.gold }}>6</CspSpan>
                <span className="mx-1 opacity-50">/</span>9
              </span>
              <CapacityPips used={6} max={9} fill={BRAND.gold} bgDim="rgba(255,255,255,0.18)" />
            </div>
          </CspDiv>

          <CspDiv
            style={{ border: `1px solid ${BRAND.divider}`, borderTop: 'none', background: BRAND.canvas }}
            className="rounded-b-md"
          >
            <table className="w-full csp-static-5aab340ea068" >
              <thead>
                <CspTr style={{ background: BRAND.surface, borderBottom: `1px solid ${BRAND.divider}` }}>
                  <Th>Vehicle</Th>
                  <Th>Company</Th>
                  <Th>Job scope</Th>
                  <Th>PIC</Th>
                  <Th align="right">Status</Th>
                </CspTr>
              </thead>
              <tbody>
                {MOCK.jobs.map((j, i) => (
                  <CspTr
                    key={j.vehicle}
                    className="group transition-colors hover:bg-[var(--hover)]"
                    style={
                      {
                        borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none',
                        ['--hover' as string]: BRAND.surface,
                      } as React.CSSProperties
                    }
                  >
                    <CspTd className="relative px-5 py-3 text-sm font-semibold" style={{ color: BRAND.inkHeading }}>
                      <CspSpan
                        style={{ background: BRAND.gold }}
                        className="absolute left-0 top-2 bottom-2 w-[3px] opacity-0 transition-opacity group-hover:opacity-100"
                      />
                      {j.vehicle}
                    </CspTd>
                    <td  className="px-5 py-3 text-sm csp-static-3b0d7f790d78">
                      {j.company}
                    </td>
                    <CspTd style={{ fontFamily: 'var(--f-jakarta)', color: BRAND.inkSoft }} className="px-5 py-3 text-sm">
                      {j.scope}
                    </CspTd>
                    <td className="px-5 py-3 text-sm">{j.pic}</td>
                    <td className="px-5 py-3 text-right">
                      <StatusPill status={j.status} variant="classic" />
                    </td>
                  </CspTr>
                ))}
              </tbody>
            </table>
          </CspDiv>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-4">
          <BacklogCard variant="classic" tone="amber" title="Wait List" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="classic" tone="green" title="Returns" subtitle="Vehicles coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="classic" tone="red" title="Breakdown" subtitle="Unscheduled · needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </CspDiv>
  );
}

// ═══════════════════════════════════════════════════════════
// 2. DARK COMMAND
// ═══════════════════════════════════════════════════════════
function DarkVariant() {
  return (
    <CspDiv style={{ background: BRAND.dark, fontFamily: 'var(--f-inter-tight)', color: '#E4E4E4' }} className="min-h-dvh">
      <CspHeader style={{ borderBottom: `1px solid ${BRAND.dark3}` }} className="px-8 py-5">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between">
          <div className="flex items-center gap-3">
            <CspDiv
              style={{ background: BRAND.gold, color: BRAND.black }}
              className="flex size-9 items-center justify-center rounded-sm text-sm font-black"
            >
              GB
            </CspDiv>
            <div>
              <CspP className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                Goldbell · 24/7 Ops
              </CspP>
              <h1  className="text-xl font-semibold tracking-tight text-white csp-static-4f6e498a58bb">
                Fleet Command
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <div className="text-right">
              <CspP className="text-[10px] uppercase tracking-[0.2em]" style={{ color: BRAND.inkSoft }}>
                Shift
              </CspP>
              <p  className="text-sm text-white csp-static-5aab340ea068">
                {MOCK.dateLabel}
              </p>
            </div>
            <CspDiv className="h-10 w-px" style={{ background: BRAND.dark3 }} />
            <div className="flex items-center gap-2">
              <CspSpan className="size-2 animate-pulse rounded-full" style={{ background: BRAND.gold }} />
              <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.gold }} className="text-2xl font-black tabular-nums">
                {MOCK.readyPct}%
              </CspSpan>
            </div>
          </div>
        </div>
      </CspHeader>

      <main className="mx-auto max-w-[1400px] space-y-6 p-8">
        {/* KPI */}
        <section className="grid grid-cols-3 gap-3">
          {MOCK.slots.map((s) => (
            <CspDiv
              key={s.key}
              style={{ background: BRAND.dark2, border: `1px solid ${BRAND.dark3}` }}
              className="p-5"
            >
              <div className="flex items-center justify-between">
                <CspP className="text-[10px] uppercase tracking-[0.3em]" style={{ color: BRAND.gold }}>
                  {s.label}
                </CspP>
                <CspSpan
                  style={{ background: 'rgba(248,179,36,0.15)', color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }}
                  className="rounded-sm px-2 py-0.5 text-[10px] font-bold"
                >
                  LIVE
                </CspSpan>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span

                  className="text-5xl font-black leading-none tabular-nums csp-static-c7a965ed930b"
                >
                  {s.used}
                </span>
                <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-xl">
                  / {s.max}
                </CspSpan>
              </div>
              <div className="mt-3 flex gap-[3px]">
                {Array.from({ length: s.max }).map((_, i) => (
                  <CspDiv
                    key={i}
                    className="h-2 flex-1"
                    style={{ background: i < s.used ? BRAND.gold : BRAND.dark3 }}
                  />
                ))}
              </div>
            </CspDiv>
          ))}
        </section>

        {/* Slot */}
        <section>
          <CspDiv
            style={{ background: BRAND.black, borderTop: `1px solid ${BRAND.gold}`, borderBottom: `1px solid ${BRAND.dark3}` }}
            className="flex items-center justify-between px-5 py-3"
          >
            <div className="flex items-center gap-3">
              <CspSpan style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }} className="text-xs font-bold">
                BLOCK · 01
              </CspSpan>
              <h3  className="text-lg font-semibold tracking-tight text-white csp-static-4f6e498a58bb">
                0930 to 1000
              </h3>
            </div>
            <CapacityPips used={6} max={9} fill={BRAND.gold} bgDim={BRAND.dark3} />
          </CspDiv>
          <CspTable className="w-full" style={{ background: BRAND.dark2, fontFamily: 'var(--f-plex-mono)' }}>
            <thead>
              <CspTr style={{ background: BRAND.black, borderBottom: `1px solid ${BRAND.dark3}` }}>
                <Th dark>Vehicle</Th>
                <Th dark>Company</Th>
                <Th dark>Job scope</Th>
                <Th dark>PIC</Th>
                <Th dark align="right">Status</Th>
              </CspTr>
            </thead>
            <tbody>
              {MOCK.jobs.map((j, i) => (
                <CspTr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.dark3}` : 'none' }}
                >
                  <td className="px-5 py-3 text-sm font-semibold text-white">{j.vehicle}</td>
                  <td  className="px-5 py-3 text-sm csp-static-ab255b520283">
                    {j.company}
                  </td>
                  <CspTd
                    style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkSoft }}
                    className="px-5 py-3 text-sm"
                  >
                    {j.scope}
                  </CspTd>
                  <td className="px-5 py-3 text-sm">{j.pic}</td>
                  <td className="px-5 py-3 text-right">
                    <StatusPill status={j.status} variant="dark" />
                  </td>
                </CspTr>
              ))}
            </tbody>
          </CspTable>
        </section>

        {/* Backlog */}
        <section className="grid grid-cols-3 gap-3">
          <BacklogCard variant="dark" tone="amber" title="Wait List" subtitle="Bumped from full slots" rows={MOCK.waitlist} emptyText="Wait list clear" />
          <BacklogCard variant="dark" tone="green" title="Returns" subtitle="Coming back" rows={MOCK.returns} emptyText="No returns today" />
          <BacklogCard variant="dark" tone="red" title="Breakdown" subtitle="Needs dispatch" rows={MOCK.breakdown} emptyText="All clear" />
        </section>
      </main>
    </CspDiv>
  );
}

// ═══════════════════════════════════════════════════════════
// 3. EDITORIAL (gold hero band, serif display)
// ═══════════════════════════════════════════════════════════
function EditorialVariant() {
  return (
    <CspDiv style={{ background: BRAND.canvas, fontFamily: 'var(--f-jakarta)', color: BRAND.ink }} className="min-h-dvh">
      {/* Hero band in gold */}
      <CspHeader style={{ background: BRAND.gold, color: BRAND.black }}>
        <div className="mx-auto max-w-[1400px] px-10 py-12">
          <div className="flex items-end justify-between">
            <div>
              <p  className="text-[10px] uppercase tracking-[0.4em] csp-static-5aab340ea068">
                Goldbell · Est. 1980 · Singapore
              </p>
              <h1

                className="mt-2 text-7xl font-light italic leading-none tracking-tight csp-static-c0df4799e3ca"
              >
                Command Center
              </h1>
              <CspP className="mt-3 max-w-md text-sm leading-relaxed" style={{ color: BRAND.inkHeading }}>
                Daily detailing operations: {MOCK.dateLabel}. {MOCK.readyPct}% of today&rsquo;s fleet ready for delivery.
              </CspP>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.3em]">Ready</p>
              <p  className="text-8xl font-light leading-none csp-static-c0df4799e3ca">
                {MOCK.readyPct}<span className="opacity-50">%</span>
              </p>
            </div>
          </div>
        </div>
        <CspDiv style={{ background: BRAND.black }} className="h-1" />
      </CspHeader>

      <main className="mx-auto max-w-[1400px] space-y-16 px-10 py-14">
        {/* KPI as editorial columns */}
        <section className="grid grid-cols-3 gap-12">
          {MOCK.slots.map((s, idx) => (
            <div key={s.key}>
              <div className="flex items-baseline justify-between">
                <CspSpan
                  style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }}
                  className="text-xs uppercase tracking-[0.3em]"
                >
                  Volume {String(idx + 1).padStart(2, '0')}
                </CspSpan>
                <CspSpan
                  style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }}
                  className="text-xs"
                >
                  {s.label}
                </CspSpan>
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <CspSpan
                  style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }}
                  className="text-7xl font-light leading-none tabular-nums"
                >
                  {s.used}
                </CspSpan>
                <CspSpan
                  style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkSoft }}
                  className="text-2xl font-light italic"
                >
                  of {s.max}
                </CspSpan>
              </div>
              <CspDiv style={{ background: BRAND.black }} className="mt-6 h-px w-full" />
              <CspDiv style={{ background: BRAND.divider }} className="mt-2 h-[2px] w-full">
                <CspDiv style={{ background: BRAND.gold, width: `${(s.used / s.max) * 100}%` }} className="h-full" />
              </CspDiv>
            </div>
          ))}
        </section>

        {/* Slot */}
        <section>
          <CspDiv className="mb-6 flex items-baseline justify-between border-b-2 pb-4" style={{ borderColor: BRAND.black }}>
            <div className="flex items-baseline gap-6">
              <CspSpan
                style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }}
                className="text-sm uppercase tracking-[0.3em]"
              >
                I.
              </CspSpan>
              <h2  className="text-5xl font-light italic csp-static-c0df4799e3ca">
                Morning slot: 0930
              </h2>
            </div>
            <span  className="text-sm tabular-nums csp-static-5aab340ea068">
              <CspSpan style={{ color: BRAND.goldDeep }}>6</CspSpan> / 9
            </span>
          </CspDiv>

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
                <CspTr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none' }}
                >
                  <CspTd
                    style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }}
                    className="py-5 text-sm tabular-nums"
                  >
                    {j.vehicle}
                  </CspTd>
                  <CspTd
                    style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }}
                    className="py-5 text-xl font-light italic"
                  >
                    {j.company}
                  </CspTd>
                  <CspTd className="py-5 text-sm" style={{ color: BRAND.inkSoft }}>
                    {j.scope}
                  </CspTd>
                  <td className="py-5 text-sm">{j.pic}</td>
                  <td className="py-5 text-right">
                    <StatusPill status={j.status} variant="editorial" />
                  </td>
                </CspTr>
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
    </CspDiv>
  );
}

// ═══════════════════════════════════════════════════════════
// 4. MINIMAL (whitespace-heavy, tiny gold accents)
// ═══════════════════════════════════════════════════════════
function MinimalVariant() {
  return (
    <CspDiv style={{ background: BRAND.canvas, fontFamily: 'var(--f-inter)', color: BRAND.ink }} className="min-h-dvh">
      <header className="mx-auto max-w-[1400px] px-12 pt-12">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CspSpan className="size-1.5 rounded-full" style={{ background: BRAND.gold }} />
              <CspP style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
                Goldbell · Fleet Operations
              </CspP>
            </div>
            <CspH1
              style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
              className="mt-3 text-4xl font-semibold tracking-tight"
            >
              Command Center
            </CspH1>
          </div>
          <div className="text-right">
            <CspP style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
              {MOCK.dateLabel}
            </CspP>
            <div className="mt-2 flex items-baseline justify-end gap-2">
              <CspSpan
                style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                className="text-4xl font-bold tabular-nums"
              >
                {MOCK.readyPct}
              </CspSpan>
              <CspSpan style={{ color: BRAND.gold }} className="text-xl font-bold">
                %
              </CspSpan>
              <CspSpan style={{ color: BRAND.inkSoft }} className="text-xs uppercase tracking-[0.3em]">
                ready
              </CspSpan>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-14 px-12 pb-16 pt-12">
        {/* KPI row */}
        <section className="grid grid-cols-3 gap-10">
          {MOCK.slots.map((s) => (
            <div key={s.key}>
              <CspP style={{ color: BRAND.inkSoft }} className="text-[10px] uppercase tracking-[0.3em]">
                {s.label}
              </CspP>
              <div className="mt-2 flex items-baseline gap-2">
                <CspSpan
                  style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                  className="text-6xl font-bold leading-none tabular-nums"
                >
                  {s.used}
                </CspSpan>
                <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-lg">
                  / {s.max}
                </CspSpan>
              </div>
              <CspDiv style={{ background: BRAND.divider }} className="mt-5 h-px w-full">
                <CspDiv style={{ background: BRAND.gold, width: `${(s.used / s.max) * 100}%` }} className="h-px" />
              </CspDiv>
            </div>
          ))}
        </section>

        {/* Slot */}
        <section>
          <div className="mb-4 flex items-baseline justify-between">
            <div className="flex items-baseline gap-4">
              <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.goldDeep }} className="text-xs">
                01
              </CspSpan>
              <CspH2
                style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }}
                className="text-2xl font-semibold tracking-tight"
              >
                0930 to 1000
              </CspH2>
            </div>
            <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }} className="text-xs tabular-nums">
              6 / 9
            </CspSpan>
          </div>
          <CspDiv style={{ background: BRAND.divider }} className="h-px w-full" />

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
                <CspTr
                  key={j.vehicle}
                  style={{ borderBottom: i < MOCK.jobs.length - 1 ? `1px solid ${BRAND.divider}` : 'none' }}
                  className="group"
                >
                  <CspTd
                    style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }}
                    className="relative py-4 text-sm font-semibold"
                  >
                    <CspSpan
                      style={{ background: BRAND.gold }}
                      className="absolute -left-4 top-1/2 size-1 -translate-y-1/2 rounded-full opacity-0 transition-opacity group-hover:opacity-100"
                    />
                    {j.vehicle}
                  </CspTd>
                  <td className="py-4 text-sm">{j.company}</td>
                  <CspTd style={{ color: BRAND.inkSoft }} className="py-4 text-sm">
                    {j.scope}
                  </CspTd>
                  <td className="py-4 text-sm">{j.pic}</td>
                  <td className="py-4 text-right">
                    <StatusPill status={j.status} variant="minimal" />
                  </td>
                </CspTr>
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
    </CspDiv>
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
      <CspTh
        className={`${base} text-left font-bold px-5 ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.gold, fontFamily: 'var(--f-plex-mono)' }}
      >
        {children}
      </CspTh>
    );
  }
  if (editorial) {
    return (
      // react-doctor-disable-next-line react-doctor/no-wide-letter-spacing -- editorial design-preview table header; intentionally wide tracking on short italic label per editorial direction
      <CspTh
        className={`${base} text-left font-medium italic ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.goldDeep, borderBottom: `1px solid ${BRAND.divider}`, paddingBottom: 12, paddingTop: 24, fontFamily: 'var(--f-cormorant)', fontSize: 13, letterSpacing: '0.15em' }}
      >
        {children}
      </CspTh>
    );
  }
  if (minimal) {
    return (
      <CspTh
        className={`${base} text-left font-semibold ${align === 'right' ? 'text-right' : ''}`}
        style={{ color: BRAND.inkSoft, paddingTop: 16, paddingBottom: 12 }}
      >
        {children}
      </CspTh>
    );
  }
  return (
    <CspTh
      className={`${base} text-left font-semibold px-5 ${align === 'right' ? 'text-right' : ''}`}
      style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-plex-mono)' }}
    >
      {children}
    </CspTh>
  );
}

function CapacityPips({ used, max, fill, bgDim }: { used: number; max: number; fill: string; bgDim: string }) {
  return (
    <div className="flex gap-[3px]">
      {Array.from({ length: max }).map((_, i) => (
        <CspSpan key={i} className="h-3 w-1" style={{ background: i < used ? fill : bgDim }} />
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
      <CspSpan
        style={{ background: c.bg, color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
        className="rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
      >
        {status}
      </CspSpan>
    );
  }

  if (variant === 'dark') {
    const c = DARK_STATUS_MAP[s] ?? DARK_STATUS_MAP.pending;
    return (
      <CspSpan
        style={{ background: c.bg, color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
        className="rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
      >
        {status}
      </CspSpan>
    );
  }

  if (variant === 'editorial') {
    return (
      <CspSpan
        style={{ color: s === 'ready' ? BRAND.ok : BRAND.goldDeep, fontFamily: 'var(--f-cormorant)' }}
        className="text-sm italic"
      >
        : {status}
      </CspSpan>
    );
  }

  // minimal
  const dotColor = s === 'ready' ? BRAND.ok : s === 'in progress' ? BRAND.gold : BRAND.borderMid;
  return (
    <CspSpan className="inline-flex items-center gap-2 text-xs" style={{ color: BRAND.ink }}>
      <CspSpan className="size-1.5 rounded-full" style={{ background: dotColor }} />
      {status}
    </CspSpan>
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
          <CspH3 style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkHeading }} className="text-3xl font-light italic">
            {title}
          </CspH3>
          <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: c.fg }} className="text-sm tabular-nums">
            {count}
          </CspSpan>
        </div>
        <CspP style={{ color: BRAND.inkSoft }} className="text-xs">
          {subtitle}
        </CspP>
        <CspDiv style={{ background: c.accent }} className="my-3 h-px w-full" />
        {rows.length === 0 ? (
          <CspP style={{ color: BRAND.inkSoft, fontFamily: 'var(--f-cormorant)' }} className="py-3 text-sm italic">
            {emptyText}
          </CspP>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.vehicle} className="flex items-baseline justify-between">
                <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }} className="text-sm">
                  {r.vehicle}
                </CspSpan>
                <CspSpan style={{ fontFamily: 'var(--f-cormorant)', color: BRAND.inkSoft }} className="text-sm italic">
                  {r.company}
                </CspSpan>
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
            <CspSpan className="size-1.5 rounded-full" style={{ background: c.accent }} />
            <CspH3 style={{ fontFamily: 'var(--f-inter-tight)', color: BRAND.inkHeading }} className="text-base font-semibold">
              {title}
            </CspH3>
          </div>
          <CspSpan
            style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkSoft }}
            className="text-xs tabular-nums"
          >
            {count}
          </CspSpan>
        </div>
        <CspP style={{ color: BRAND.inkSoft }} className="mt-0.5 text-xs">
          {subtitle}
        </CspP>
        <CspDiv style={{ background: BRAND.divider }} className="mt-3 h-px" />
        {rows.length === 0 ? (
          <CspP style={{ color: BRAND.inkSoft }} className="py-3 text-xs italic">
            {emptyText}
          </CspP>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {rows.map((r) => (
              <li key={r.vehicle} className="flex items-baseline justify-between py-1">
                <CspSpan style={{ fontFamily: 'var(--f-plex-mono)', color: BRAND.inkHeading }} className="text-xs">
                  {r.vehicle}
                </CspSpan>
                <CspSpan style={{ color: BRAND.inkSoft }} className="text-xs">
                  {r.company}
                </CspSpan>
              </li>
            ))}
          </ul>
        )}
      </article>
    );
  }

  // classic + dark: solid headed card
  return (
    <CspArticle
      style={{
        background: variant === 'dark' ? BRAND.dark2 : BRAND.canvas,
        border: variant === 'dark' ? `1px solid ${BRAND.dark3}` : `1px solid ${BRAND.divider}`,
      }}
      className="overflow-hidden rounded-md"
    >
      <CspDiv style={{ background: c.bg, color: c.fg }} className="flex items-center justify-between px-4 py-3">
        <div>
          <p  className="text-sm font-extrabold tracking-tight csp-static-4f6e498a58bb">
            {title}
          </p>
          <p className="text-[11px] opacity-80">{subtitle}</p>
        </div>
        <CspSpan
          style={{ background: 'rgba(255,255,255,0.22)', color: c.fg, fontFamily: 'var(--f-plex-mono)' }}
          className="rounded-sm px-2 py-0.5 text-xs font-bold tabular-nums"
        >
          {count}
        </CspSpan>
      </CspDiv>
      {rows.length === 0 ? (
        <CspP
          className="py-5 text-center text-xs italic"
          style={{ color: variant === 'dark' ? BRAND.inkSoft : BRAND.inkSoft }}
        >
          {emptyText}
        </CspP>
      ) : (
        <CspUl
          className="divide-y"
          style={{ borderColor: variant === 'dark' ? BRAND.dark3 : BRAND.divider, color: variant === 'dark' ? '#E4E4E4' : BRAND.ink }}
        >
          {rows.map((r, i) => (
            <CspLi key={r.vehicle} className="px-4 py-2.5" style={{ borderTop: i === 0 ? 'none' : undefined }}>
              <p  className="text-sm font-semibold csp-static-5aab340ea068">
                {r.vehicle}
              </p>
              <CspP className="text-[11px]" style={{ color: variant === 'dark' ? BRAND.inkSoft : BRAND.inkSoft }}>
                {r.company}
              </CspP>
            </CspLi>
          ))}
        </CspUl>
      )}
    </CspArticle>
  );
}
