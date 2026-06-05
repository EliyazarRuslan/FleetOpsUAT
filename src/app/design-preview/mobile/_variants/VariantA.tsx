/**
 * VariantA — Editorial direction (mobile mockup)
 *
 * Mocks 3 native Android screens as HTML for browser preview before porting to
 * Jetpack Compose. Renders inside a phone-viewport container (390×844). The
 * outer phone-frame chrome is provided by the parent route.
 *
 * Editorial style: serif display headings, generous whitespace, hairline rows,
 * gold accents used sparingly, warm paper background.
 */

type ScreenKey = 'recoveries' | 'vouchers' | 'customer-charges';

// ─────────────────────────────────────────────────────────────
// Palette (inline to keep this file self-contained)
// ─────────────────────────────────────────────────────────────
const C = {
  paper: '#FAF8F4',
  ink: '#1A1A1A',
  inkSoft: '#6B6B6B',
  gold: '#DCAE2C',
  goldSoft: '#FDEBC2',
  divider: '#E5E0D6',
  alert: '#B42318',
};

// ─────────────────────────────────────────────────────────────
// Mock data (Goldbell-flavoured, Singapore plates)
// ─────────────────────────────────────────────────────────────
const RECOVERIES: ReadonlyArray<{
  time: string;
  plate: string;
  customer: string;
  incident: string;
  urgent: boolean;
}> = [
  { time: '08:12', plate: 'SNU8247B', customer: 'Teckwah Logistics', incident: 'Engine overheat', urgent: true },
  { time: '09:05', plate: 'SLA1234A', customer: 'Ang Mo Kio Industrial', incident: 'Flat tyre · rear left', urgent: false },
  { time: '10:30', plate: 'GBL6522J', customer: 'JT International', incident: 'Battery dead', urgent: false },
  { time: '11:48', plate: 'SHB9876Z', customer: 'PSA Marine', incident: 'Collision · minor', urgent: true },
  { time: '13:20', plate: 'SMW3697U', customer: 'Satomas Pte Ltd', incident: 'Brake failure', urgent: true },
  { time: '14:55', plate: 'SPE1287B', customer: 'Samsung SDS Asia', incident: 'AC compressor', urgent: false },
];

const VOUCHERS: ReadonlyArray<{
  ref: string;
  customer: string;
  amount: string;
  status: 'issued' | 'sent' | 'redeemed';
}> = [
  { ref: 'V-20260526-0042', customer: 'Teckwah Logistics', amount: 'S$ 250.00', status: 'redeemed' },
  { ref: 'V-20260526-0041', customer: 'Penta Ocean', amount: 'S$ 120.00', status: 'sent' },
  { ref: 'V-20260526-0040', customer: 'JT International', amount: 'S$ 80.00', status: 'issued' },
  { ref: 'V-20260526-0039', customer: 'Sembcorp Marine', amount: 'S$ 450.00', status: 'sent' },
  { ref: 'V-20260526-0038', customer: 'Ang Mo Kio Industrial', amount: 'S$ 75.00', status: 'issued' },
];

const CHARGES: ReadonlyArray<{
  ref: string;
  customer: string;
  category: string;
  amount: string;
  status: 'draft' | 'sent' | 'paid' | 'waived';
}> = [
  { ref: 'CH-20260526-0118', customer: 'Teckwah Logistics', category: 'CLAIM · OWN DAMAGE', amount: 'S$ 1,840.00', status: 'sent' },
  { ref: 'CH-20260526-0117', customer: 'PSA Marine', category: 'EXCESS · COLLISION', amount: 'S$ 800.00', status: 'paid' },
  { ref: 'CH-20260526-0116', customer: 'JT International', category: 'TRAFFIC FINE', amount: 'S$ 150.00', status: 'draft' },
  { ref: 'CH-20260526-0115', customer: 'Satomas Pte Ltd', category: 'TOWING · RECOVERY', amount: 'S$ 320.00', status: 'sent' },
  { ref: 'CH-20260526-0114', customer: 'Samsung SDS Asia', category: 'ADMIN · LATE RETURN', amount: 'S$ 60.00', status: 'paid' },
];

// ─────────────────────────────────────────────────────────────
// Tiny inline icons
// ─────────────────────────────────────────────────────────────
function Chevron() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden>
      <path d="M2 1L8 7L2 13" stroke="#1A1A1A" strokeWidth="1.25" strokeLinecap="square" />
    </svg>
  );
}

function PlusGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
      <path d="M7 1V13M1 7H13" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────
// Shared chrome
// ─────────────────────────────────────────────────────────────
function Eyebrow({ section }: { section: string }) {
  return (
    <p
      className="font-mono text-[9px] uppercase"
      style={{ color: C.inkSoft, letterSpacing: '0.22em' }}
    >
      FLEETOPS&nbsp;&nbsp;/&nbsp;&nbsp;{section}
    </p>
  );
}

function FilterChips({
  options,
  active,
}: {
  options: ReadonlyArray<string>;
  active: string;
}) {
  return (
    <div className="flex items-center gap-5 px-6 pb-4">
      {options.map((opt) => {
        const isActive = opt === active;
        return (
          <span
            key={opt}
            className="text-[10px] font-semibold uppercase"
            style={{
              letterSpacing: '0.18em',
              color: isActive ? C.ink : C.inkSoft,
              borderBottom: isActive ? `1.5px solid ${C.gold}` : '1.5px solid transparent',
              paddingBottom: 4,
            }}
          >
            {opt}
          </span>
        );
      })}
    </div>
  );
}

function StickyFab({ label }: { label: string }) {
  return (
    <div
      className="absolute bottom-0 left-0 right-0 flex items-center justify-end px-6 pb-6 pt-3"
      style={{
        background:
          'linear-gradient(to top, rgba(250,248,244,1) 60%, rgba(250,248,244,0) 100%)',
      }}
    >
      <button
        type="button"
        className="flex items-center gap-2 px-5 py-3 text-[11px] font-bold uppercase"
        style={{
          background: C.gold,
          color: C.ink,
          letterSpacing: '0.18em',
          borderRadius: 0,
        }}
      >
        <PlusGlyph />
        {label}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Screen 1 — Recoveries
// ─────────────────────────────────────────────────────────────
function RecoveriesScreen() {
  return (
    <>
      <header className="px-6 pt-10 pb-4">
        <Eyebrow section="RECOVERIES" />
        <h1
          className="font-serif text-[34px] font-normal leading-[1.05] tracking-tight"
          style={{ color: C.ink, marginTop: 14 }}
        >
          Active
          <br />
          Recoveries
        </h1>
        <p className="mt-3 font-mono text-[10px]" style={{ color: C.inkSoft, letterSpacing: '0.08em' }}>
          Wed · 26 May 2026 · 6 open
        </p>
      </header>

      <FilterChips options={['URGENT', 'OPEN', 'RESOLVED']} active="URGENT" />

      <div className="px-6">
        <div style={{ borderTop: `1px solid ${C.divider}` }} />
        {RECOVERIES.map((r) => (
          <div
            key={r.plate + r.time}
            className="flex items-center justify-between py-4"
            style={{ borderBottom: `1px solid ${C.divider}` }}
          >
            <div className="flex-1 min-w-0">
              <p
                className="font-mono text-[10px]"
                style={{ color: C.inkSoft, letterSpacing: '0.1em' }}
              >
                {r.time}
              </p>
              <p className="mt-1 text-[13px] font-semibold" style={{ color: C.ink, letterSpacing: '0.04em' }}>
                {r.plate}
              </p>
              <p className="mt-0.5 font-serif text-[15px] leading-tight" style={{ color: C.ink }}>
                {r.customer}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                {r.urgent ? (
                  <span
                    className="px-1.5 py-0.5 text-[9px] font-bold uppercase"
                    style={{
                      background: C.goldSoft,
                      color: C.ink,
                      letterSpacing: '0.14em',
                    }}
                  >
                    URGENT
                  </span>
                ) : null}
                <span className="text-[11px]" style={{ color: C.inkSoft }}>
                  {r.incident}
                </span>
              </div>
            </div>
            <div className="ml-3 shrink-0">
              <Chevron />
            </div>
          </div>
        ))}
      </div>

      <StickyFab label="New" />
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Screen 2 — Vouchers
// ─────────────────────────────────────────────────────────────
function VouchersScreen() {
  return (
    <>
      <header className="px-6 pt-10 pb-4">
        <Eyebrow section="VOUCHERS" />
        <h1
          className="font-serif text-[34px] font-normal leading-[1.05] tracking-tight"
          style={{ color: C.ink, marginTop: 14 }}
        >
          Issued
          <br />
          Vouchers
        </h1>
      </header>

      {/* Stat strip */}
      <div className="grid grid-cols-2 gap-0 px-6 pb-6 pt-2">
        <div style={{ borderRight: `1px solid ${C.divider}`, paddingRight: 16 }}>
          <p className="font-serif text-[44px] font-normal leading-none" style={{ color: C.ink }}>
            12
          </p>
          <p
            className="mt-2 font-mono text-[9px] uppercase"
            style={{ color: C.inkSoft, letterSpacing: '0.18em' }}
          >
            Issued today
          </p>
        </div>
        <div style={{ paddingLeft: 16 }}>
          <p className="font-serif text-[44px] font-normal leading-none" style={{ color: C.ink }}>
            3
          </p>
          <p
            className="mt-2 font-mono text-[9px] uppercase"
            style={{ color: C.inkSoft, letterSpacing: '0.18em' }}
          >
            Redeemed
          </p>
        </div>
      </div>

      <FilterChips options={['ALL', 'RECOVERY', 'EXCHANGE']} active="ALL" />

      <div className="px-6">
        <div style={{ borderTop: `1px solid ${C.divider}` }} />
        {VOUCHERS.map((v) => (
          <div
            key={v.ref}
            className="flex items-start justify-between py-4"
            style={{ borderBottom: `1px solid ${C.divider}` }}
          >
            <div className="flex-1 min-w-0 pr-4">
              <p
                className="font-mono text-[10px]"
                style={{ color: C.inkSoft, letterSpacing: '0.06em' }}
              >
                {v.ref}
              </p>
              <p className="mt-1 font-serif text-[15px] leading-tight" style={{ color: C.ink }}>
                {v.customer}
              </p>
            </div>
            <div className="text-right">
              <p className="font-serif text-[16px] leading-none" style={{ color: C.ink }}>
                {v.amount}
              </p>
              <p
                className="mt-1.5 text-[10px] lowercase"
                style={{
                  color: v.status === 'redeemed' ? C.gold : C.inkSoft,
                  letterSpacing: '0.08em',
                }}
              >
                {v.status}
              </p>
            </div>
          </div>
        ))}
      </div>

      <StickyFab label="Issue" />
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Screen 3 — Customer Charges
// ─────────────────────────────────────────────────────────────
function CustomerChargesScreen() {
  const statusColor = (s: (typeof CHARGES)[number]['status']): string => {
    if (s === 'paid') return C.gold;
    if (s === 'draft') return C.alert;
    return C.inkSoft;
  };

  return (
    <>
      <header className="px-6 pt-10 pb-4">
        <Eyebrow section="FINANCE" />
        <h1
          className="font-serif text-[34px] font-normal leading-[1.05] tracking-tight"
          style={{ color: C.ink, marginTop: 14 }}
        >
          Customer
          <br />
          Charges
        </h1>
      </header>

      {/* Three-number strip */}
      <div className="grid grid-cols-3 gap-0 px-6 pb-6 pt-2">
        <div style={{ borderRight: `1px solid ${C.divider}`, paddingRight: 12 }}>
          <p className="font-serif text-[36px] font-normal leading-none" style={{ color: C.ink }}>
            7
          </p>
          <p
            className="mt-2 font-mono text-[9px] uppercase"
            style={{ color: C.inkSoft, letterSpacing: '0.16em' }}
          >
            Draft
          </p>
        </div>
        <div style={{ borderRight: `1px solid ${C.divider}`, paddingLeft: 12, paddingRight: 12 }}>
          <p className="font-serif text-[36px] font-normal leading-none" style={{ color: C.ink }}>
            14
          </p>
          <p
            className="mt-2 font-mono text-[9px] uppercase"
            style={{ color: C.inkSoft, letterSpacing: '0.16em' }}
          >
            Sent
          </p>
        </div>
        <div style={{ paddingLeft: 12 }}>
          <p className="font-serif text-[36px] font-normal leading-none" style={{ color: C.ink }}>
            22
          </p>
          <p
            className="mt-2 font-mono text-[9px] uppercase"
            style={{ color: C.inkSoft, letterSpacing: '0.16em' }}
          >
            Paid
          </p>
        </div>
      </div>

      <FilterChips options={['ALL', 'DRAFT', 'SENT', 'PAID', 'WAIVED']} active="ALL" />

      <div className="px-6">
        <div style={{ borderTop: `1px solid ${C.divider}` }} />
        {CHARGES.map((c) => (
          <div
            key={c.ref}
            className="flex items-start justify-between py-4"
            style={{ borderBottom: `1px solid ${C.divider}` }}
          >
            <div className="flex-1 min-w-0 pr-4">
              <p
                className="font-mono text-[10px]"
                style={{ color: C.inkSoft, letterSpacing: '0.06em' }}
              >
                {c.ref}
              </p>
              <p className="mt-1 font-serif text-[15px] leading-tight" style={{ color: C.ink }}>
                {c.customer}
              </p>
              <p
                className="mt-1.5 text-[9px] font-semibold uppercase"
                style={{ color: C.gold, letterSpacing: '0.16em' }}
              >
                {c.category}
              </p>
            </div>
            <div className="text-right">
              <p className="font-serif text-[16px] leading-none" style={{ color: C.ink }}>
                {c.amount}
              </p>
              <p
                className="mt-1.5 text-[10px] lowercase"
                style={{ color: statusColor(c.status), letterSpacing: '0.08em' }}
              >
                {c.status}
              </p>
            </div>
          </div>
        ))}
      </div>

      <StickyFab label="New Charge" />
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Entry
// ─────────────────────────────────────────────────────────────
export default function VariantA({ screen }: { screen: ScreenKey }) {
  return (
    <div
      className="relative overflow-hidden"
      style={{
        width: 390,
        height: 844,
        background: C.paper,
        color: C.ink,
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Editorial top hairline */}
      <div style={{ background: C.gold, height: 2 }} />

      <div className="relative" style={{ height: 'calc(100% - 2px)', overflow: 'hidden' }}>
        {screen === 'recoveries' && <RecoveriesScreen />}
        {screen === 'vouchers' && <VouchersScreen />}
        {screen === 'customer-charges' && <CustomerChargesScreen />}
      </div>
    </div>
  );
}
