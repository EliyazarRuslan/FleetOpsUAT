'use client';

// ═══════════════════════════════════════════════════════════
// VARIANT B — NEO-BRUTALIST
// Mobile mockups: recoveries / vouchers / customer-charges
// Pure presentational. Hardcoded mock data. Tailwind only.
// ═══════════════════════════════════════════════════════════

type Screen = 'recoveries' | 'vouchers' | 'customer-charges';

interface VariantBProps {
  screen: Screen;
}

// ── Palette tokens (used inline because Tailwind arbitrary values
//    are fine but repeated hex strings get noisy)
const C = {
  bg: '#F5F1E8',
  panel: '#FFFFFF',
  ink: '#000000',
  gold: '#F8B324',
  goldDark: '#DCAE2C',
  red: '#E03A3A',
  green: '#2E7D32',
};

// ─── Mock data ──────────────────────────────────────────────

const RECOVERIES = [
  { time: '14:32', plate: 'SLA1234A', customer: 'JT INTERNATIONAL', incident: 'BATTERY FLAT · PIE EXIT 16', status: 'URGENT' as const },
  { time: '13:51', plate: 'GBL6522J', customer: 'SATOMAS PTE LTD', incident: 'FLAT TYRE · AYE TUAS', status: 'DISPATCHED' as const },
  { time: '12:18', plate: 'SMW3697U', customer: 'PSA MARINE', incident: 'ENGINE OVERHEAT · TPE', status: 'ON SITE' as const },
  { time: '11:04', plate: 'SNU4411X', customer: 'TECKWAH LOGISTICS', incident: 'NO START · CUSTOMER YARD', status: 'QUEUED' as const },
  { time: '10:22', plate: 'SLW8821A', customer: 'ANG MO KIO INDUSTRIAL', incident: 'AIRCON FAIL · BKE', status: 'QUEUED' as const },
  { time: '09:47', plate: 'SPE1287B', customer: 'SAMSUNG SDS ASIA', incident: 'ACCIDENT MINOR · KPE', status: 'CLOSED' as const },
];

const VOUCHERS = [
  { ref: 'V-20260526-0042', customer: 'JT INTERNATIONAL', amount: 'SGD 150.00', kind: 'RECOVERY', status: 'ISSUED' as const },
  { ref: 'V-20260526-0041', customer: 'PSA MARINE', amount: 'SGD 80.00', kind: 'EXCHANGE', status: 'SENT' as const },
  { ref: 'V-20260525-0038', customer: 'TECKWAH LOGISTICS', amount: 'SGD 220.00', kind: 'RECOVERY', status: 'REDEEMED' as const },
  { ref: 'V-20260525-0036', customer: 'ANG MO KIO INDUSTRIAL', amount: 'SGD 60.00', kind: 'EXCHANGE', status: 'SENT' as const },
  { ref: 'V-20260524-0029', customer: 'SAMSUNG SDS ASIA', amount: 'SGD 300.00', kind: 'RECOVERY', status: 'ISSUED' as const },
];

const CHARGES = [
  { ref: 'C-20260526-0118', customer: 'JT INTERNATIONAL', category: 'DAMAGE · BUMPER', amount: 'SGD 480.00', status: 'SENT' as const },
  { ref: 'C-20260526-0117', customer: 'PSA MARINE', category: 'EXCESS MILEAGE', amount: 'SGD 92.50', status: 'PAID' as const },
  { ref: 'C-20260525-0114', customer: 'SATOMAS PTE LTD', category: 'CLEANING FEE', amount: 'SGD 60.00', status: 'DRAFT' as const },
  { ref: 'C-20260525-0112', customer: 'TECKWAH LOGISTICS', category: 'TRAFFIC FINE', amount: 'SGD 140.00', status: 'SENT' as const },
  { ref: 'C-20260524-0108', customer: 'ANG MO KIO INDUSTRIAL', category: 'LATE RETURN', amount: 'SGD 35.00', status: 'WAIVED' as const },
];

const CHARGE_STATS: { label: string; value: string; tinted: boolean }[] = [
  { label: 'DRAFT', value: '04', tinted: false },
  { label: 'SENT', value: '11', tinted: true },
  { label: 'PAID', value: '23', tinted: false },
  { label: 'WAIVED', value: '02', tinted: false },
];

// ─── Status pill helper (square, mono, hard border) ─────────

function StatusSquare({ label, tone }: { label: string; tone: 'gold' | 'red' | 'black' | 'green' | 'white' }) {
  const tones = {
    gold: { bg: C.gold, fg: C.ink },
    red: { bg: C.red, fg: '#FFFFFF' },
    black: { bg: C.ink, fg: '#FFFFFF' },
    green: { bg: C.green, fg: '#FFFFFF' },
    white: { bg: '#FFFFFF', fg: C.ink },
  }[tone];
  return (
    <span
      className="inline-block border-2 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-widest"
      style={{ background: tones.bg, color: tones.fg, borderColor: C.ink }}
    >
      {label}
    </span>
  );
}

function recoveryTone(status: (typeof RECOVERIES)[number]['status']) {
  if (status === 'URGENT') return 'red';
  if (status === 'DISPATCHED') return 'gold';
  if (status === 'ON SITE') return 'black';
  if (status === 'CLOSED') return 'white';
  return 'white';
}

function voucherTone(status: (typeof VOUCHERS)[number]['status']) {
  if (status === 'ISSUED') return 'gold';
  if (status === 'SENT') return 'black';
  if (status === 'REDEEMED') return 'green';
  return 'white';
}

function chargeTone(status: (typeof CHARGES)[number]['status']) {
  if (status === 'DRAFT') return 'white';
  if (status === 'SENT') return 'gold';
  if (status === 'PAID') return 'green';
  if (status === 'WAIVED') return 'black';
  return 'white';
}

// ─── Reusable bits ──────────────────────────────────────────

function HeaderBar({ title, counter }: { title: string; counter: string }) {
  return (
    <div className="flex items-center justify-between border-b-[3px] px-4 py-3" style={{ background: C.ink, borderColor: C.ink }}>
      <h1 className="font-mono text-base font-black uppercase tracking-widest text-white">{title}</h1>
      <span
        className="border-2 px-2 py-1 font-mono text-[11px] font-black uppercase tracking-widest"
        style={{ background: C.gold, color: C.ink, borderColor: C.gold }}
      >
        {counter}
      </span>
    </div>
  );
}

function FilterButton({ label, active }: { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      className="flex-1 border-2 px-2 py-2 font-mono text-[11px] font-bold uppercase tracking-widest"
      style={{
        borderColor: C.ink,
        background: active ? C.gold : C.panel,
        color: C.ink,
      }}
    >
      {label}
    </button>
  );
}

function Fab() {
  return (
    <button
      type="button"
      aria-label="Add"
      className="absolute bottom-5 right-4 flex h-14 w-14 items-center justify-center border-[3px] font-mono text-2xl font-black"
      style={{
        background: C.gold,
        color: C.ink,
        borderColor: C.ink,
        boxShadow: `4px 4px 0 0 ${C.ink}`,
      }}
    >
      +
    </button>
  );
}

// ─── Screens ────────────────────────────────────────────────

function RecoveriesScreen() {
  return (
    <>
      <HeaderBar title="RECOVERIES" counter="12 OPEN" />

      <div className="flex gap-2 border-b-[3px] px-4 py-3" style={{ borderColor: C.ink, background: C.bg }}>
        <FilterButton label="ALL" active />
        <FilterButton label="URGENT" />
        <FilterButton label="MINE" />
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" style={{ background: C.bg }}>
        {RECOVERIES.map((r) => (
          <div
            key={r.plate + r.time}
            className="relative border-2 p-3"
            style={{ borderColor: C.ink, background: C.panel, boxShadow: `4px 4px 0 0 ${C.ink}` }}
          >
            <div className="flex items-start justify-between">
              <span className="font-mono text-[11px] font-bold uppercase tracking-widest" style={{ color: C.ink }}>
                {r.time}
              </span>
              <StatusSquare label={r.status} tone={recoveryTone(r.status)} />
            </div>

            <p className="mt-1 font-mono text-2xl font-black uppercase tracking-wider" style={{ color: C.ink }}>
              {r.plate}
            </p>
            <p className="font-mono text-[11px] font-bold uppercase tracking-widest" style={{ color: C.ink }}>
              {r.customer}
            </p>
            <p className="mt-1 pr-10 font-mono text-[10px] uppercase tracking-wider" style={{ color: C.ink, opacity: 0.7 }}>
              {r.incident}
            </p>

            <button
              type="button"
              aria-label="Open"
              className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center border-2 font-mono text-base font-black"
              style={{ background: C.panel, color: C.ink, borderColor: C.ink }}
            >
              →
            </button>
          </div>
        ))}
      </div>

      <Fab />
    </>
  );
}

function VouchersScreen() {
  return (
    <>
      <HeaderBar title="VOUCHERS" counter="42" />

      <div className="grid grid-cols-2 gap-3 px-4 pt-3" style={{ background: C.bg }}>
        <div className="border-2 p-3" style={{ borderColor: C.ink, background: C.panel, boxShadow: `4px 4px 0 0 ${C.ink}` }}>
          <p className="font-mono text-[10px] font-bold uppercase tracking-widest">ISSUED</p>
          <p className="mt-1 font-mono text-6xl font-black leading-none" style={{ color: C.ink }}>
            12
          </p>
        </div>
        <div className="border-2 p-3" style={{ borderColor: C.ink, background: C.gold, boxShadow: `4px 4px 0 0 ${C.ink}` }}>
          <p className="font-mono text-[10px] font-bold uppercase tracking-widest">REDEEMED</p>
          <p className="mt-1 font-mono text-6xl font-black leading-none" style={{ color: C.ink }}>
            03
          </p>
        </div>
      </div>

      <div className="flex gap-2 px-4 py-3" style={{ background: C.bg }}>
        <FilterButton label="ALL" active />
        <FilterButton label="RECOVERY" />
        <FilterButton label="EXCHANGE" />
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-3" style={{ background: C.bg }}>
        {VOUCHERS.map((v) => (
          <div
            key={v.ref}
            className="border-2 p-3"
            style={{ borderColor: C.ink, background: C.panel, boxShadow: `4px 4px 0 0 ${C.ink}` }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[12px] font-black uppercase tracking-wider" style={{ color: C.ink }}>
                  {v.ref}
                </p>
                <p className="mt-1 font-mono text-[10px] font-bold uppercase tracking-widest" style={{ color: C.ink }}>
                  {v.customer}
                </p>
                <p className="mt-0.5 font-mono text-[11px] font-black uppercase tracking-wider" style={{ color: C.ink }}>
                  {v.amount} · {v.kind}
                </p>
              </div>
              <StatusSquare label={v.status} tone={voucherTone(v.status)} />
            </div>
          </div>
        ))}
      </div>

      <Fab />
    </>
  );
}

function ChargesScreen() {
  return (
    <>
      <HeaderBar title="CHARGES" counter="40" />

      <div className="grid grid-cols-2 gap-3 px-4 pt-3" style={{ background: C.bg }}>
        {CHARGE_STATS.map((s) => (
          <div
            key={s.label}
            className="border-2 p-3"
            style={{
              borderColor: C.ink,
              background: s.tinted ? C.gold : C.panel,
              boxShadow: `4px 4px 0 0 ${C.ink}`,
            }}
          >
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest">{s.label}</p>
            <p className="mt-1 font-mono text-4xl font-black leading-none" style={{ color: C.ink }}>
              {s.value}
            </p>
          </div>
        ))}
      </div>

      <div className="flex gap-2 px-4 py-3" style={{ background: C.bg }}>
        <FilterButton label="ALL" active />
        <FilterButton label="OPEN" />
        <FilterButton label="CLOSED" />
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-3" style={{ background: C.bg }}>
        {CHARGES.map((c) => (
          <div
            key={c.ref}
            className="border-2 p-3"
            style={{ borderColor: C.ink, background: C.panel, boxShadow: `4px 4px 0 0 ${C.ink}` }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[12px] font-black uppercase tracking-wider" style={{ color: C.ink }}>
                  {c.ref}
                </p>
                <p className="mt-1 font-mono text-[10px] font-bold uppercase tracking-widest" style={{ color: C.ink }}>
                  {c.customer}
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-widest" style={{ color: C.ink, opacity: 0.7 }}>
                  {c.category}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <p className="font-mono text-2xl font-black leading-none" style={{ color: C.ink }}>
                  {c.amount.replace('SGD ', '')}
                </p>
                <StatusSquare label={c.status} tone={chargeTone(c.status)} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <Fab />
    </>
  );
}

// ─── Default export ─────────────────────────────────────────

export default function VariantB({ screen }: VariantBProps) {
  return (
    <div
      className="relative flex h-[844px] w-[390px] flex-col overflow-hidden"
      style={{ background: C.bg, color: C.ink }}
    >
      {screen === 'recoveries' && <RecoveriesScreen />}
      {screen === 'vouchers' && <VouchersScreen />}
      {screen === 'customer-charges' && <ChargesScreen />}
    </div>
  );
}
