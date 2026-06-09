// ───────────────────────────────────────────────────────────────
// Variant C — Liquid Glass / iOS 26 direction
// Mocked native Android screens rendered as HTML for browser
// preview. Pure presentational, no hooks, Tailwind only.
// ───────────────────────────────────────────────────────────────

type Screen = 'recoveries' | 'vouchers' | 'customer-charges';
type Chrome = 'ios' | 'android' | 'none';

interface VariantCProps {
  screen: Screen;
  chrome?: Chrome;
}

const FONT_STACKS: Record<Chrome, string> = {
  ios: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
  android: '"Roboto", "Roboto Flex", "Noto Sans", system-ui, sans-serif',
  none: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
};

export default function VariantC({ screen, chrome = 'ios' }: VariantCProps) {
  const showStatusBar = chrome === 'ios';
  const contentHeight = showStatusBar ? 'h-[calc(100%-44px)]' : 'h-full';

  return (
    <div
      className="relative h-[844px] w-[390px] overflow-hidden bg-gradient-to-br from-amber-100 via-rose-50 to-blue-50 font-sans text-[#111213] antialiased"
      style={{ fontFamily: FONT_STACKS[chrome] }}
    >
      {/* Ambient gradient blobs */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-24 -top-24 h-[360px] w-[360px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(248,179,36,0.55), transparent 60%)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-32 -right-24 h-[420px] w-[420px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(244,114,182,0.45), transparent 60%)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-1/3 -left-20 h-[260px] w-[260px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(59,130,246,0.35), transparent 60%)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(800px 400px at 50% -10%, rgba(255,255,255,0.6), transparent 60%)',
        }}
      />

      {/* iOS-style status bar (Android variant skips this — outer chrome paints its own) */}
      {showStatusBar && <StatusBar />}

      {/* Screen content */}
      <div className={`relative z-10 flex ${contentHeight} flex-col`}>
        {screen === 'recoveries' && <RecoveriesScreen />}
        {screen === 'vouchers' && <VouchersScreen />}
        {screen === 'customer-charges' && <ChargesScreen />}
      </div>

      {/* Floating tab bar — shared across screens */}
      <TabBar
        activeKey={
          screen === 'recoveries' ? 'recovery' : screen === 'vouchers' ? 'jobs' : 'jobs'
        }
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Status bar
// ═══════════════════════════════════════════════════════════
function StatusBar() {
  return (
    <div className="relative z-20 flex h-11 items-end justify-between px-7 pb-1.5 text-[14px] font-semibold tracking-tight text-[#111213]">
      <span>9:41</span>
      <div className="flex items-center gap-1.5">
        <SignalIcon />
        <WifiIcon />
        <BatteryIcon />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// RECOVERIES
// ═══════════════════════════════════════════════════════════
function RecoveriesScreen() {
  const items = [
    {
      plate: 'SNU8247B',
      customer: 'Teckwah Logistics',
      time: '08:42',
      urgency: 'URGENT' as const,
      location: 'PIE near Adam Rd',
    },
    {
      plate: 'GBL6522J',
      customer: 'JT International',
      time: '09:15',
      urgency: 'URGENT' as const,
      location: 'KJE Choa Chu Kang',
    },
    {
      plate: 'SLA1234A',
      customer: 'Ang Mo Kio Industrial',
      time: '09:48',
      urgency: 'OPEN' as const,
      location: 'CTE before Braddell',
    },
    {
      plate: 'SMW3697U',
      customer: 'Satomas Pte Ltd',
      time: '10:02',
      urgency: 'OPEN' as const,
      location: 'AYE near Alexandra',
    },
    {
      plate: 'SPE1287B',
      customer: 'Samsung SDS Asia',
      time: '10:33',
      urgency: 'OPEN' as const,
      location: 'BKE near Dairy Farm',
    },
    {
      plate: 'PC8175X',
      customer: 'Penta Ocean',
      time: '11:01',
      urgency: 'URGENT' as const,
      location: 'TPE near Punggol',
    },
  ];

  return (
    <>
      {/* Glass header */}
      <header className="px-5 pb-3 pt-2">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[#111213]">
              Recoveries
            </h1>
            <p className="mt-1 text-[13px] text-[#46474A]">
              <span className="font-semibold text-[#E03A3A]">3 urgent</span>
              <span className="mx-1.5 text-[#46474A]/40">·</span>
              12 active jobs
            </p>
          </div>
          <button type="button" aria-label="Notifications" className="grid size-11 place-items-center rounded-2xl border border-white/60 bg-white/40 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.04)] transition active:scale-95">
            <BellIcon />
            <span className="absolute -mt-7 ml-5 size-2.5 rounded-full bg-[#E03A3A] ring-2 ring-white/80" />
          </button>
        </div>
      </header>

      {/* Segmented control */}
      <div className="px-5 pt-2">
        <div className="flex items-center gap-1 rounded-full border border-white/60 bg-white/40 p-1 backdrop-blur-xl shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
          <SegmentButton label="URGENT" count="3" active />
          <SegmentButton label="OPEN" count="9" />
          <SegmentButton label="RESOLVED" count="24" />
        </div>
      </div>

      {/* Rows */}
      <div className="mt-3 flex-1 overflow-hidden px-5 pb-28">
        <div className="space-y-2.5">
          {items.map((it) => (
            <RecoveryRow key={it.plate} {...it} />
          ))}
        </div>
      </div>
    </>
  );
}

function RecoveryRow({
  plate,
  customer,
  time,
  urgency,
  location,
}: {
  plate: string;
  customer: string;
  time: string;
  urgency: 'URGENT' | 'OPEN';
  location: string;
}) {
  return (
    <div className="group flex items-center gap-3 rounded-2xl border border-white/60 bg-white/50 px-3 py-3 backdrop-blur-xl shadow-[0_4px_18px_rgba(17,18,19,0.04)] transition active:scale-[0.99]">
      {/* leading vehicle blob */}
      <div className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-white/80 to-white/30 ring-1 ring-white/70">
        <VehicleIcon />
        {urgency === 'URGENT' && (
          <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-[#E03A3A] ring-2 ring-white/90" />
        )}
      </div>

      {/* middle */}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p
            className="truncate text-[15px] font-semibold tracking-tight text-[#111213]"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {plate}
          </p>
          <span
            className="text-[10.5px] text-[#46474A]/70"
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
          >
            {time}
          </span>
        </div>
        <p className="truncate text-[12.5px] text-[#46474A]">{customer}</p>
        <p className="mt-0.5 truncate text-[11px] text-[#46474A]/70">{location}</p>
      </div>

      {/* trailing */}
      <div className="flex items-center gap-2">
        <UrgencyPill urgency={urgency} />
        <ChevronIcon />
      </div>
    </div>
  );
}

function UrgencyPill({ urgency }: { urgency: 'URGENT' | 'OPEN' }) {
  if (urgency === 'URGENT') {
    return (
      <span className="rounded-full bg-gradient-to-br from-[#FF5A5A] to-[#E03A3A] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white shadow-[0_4px_10px_rgba(224,58,58,0.35)]">
        Urgent
      </span>
    );
  }
  return (
    <span className="rounded-full bg-gradient-to-br from-[#FFCB52] to-[#F8B324] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#3a2900] shadow-[0_4px_10px_rgba(248,179,36,0.35)]">
      Open
    </span>
  );
}

// ═══════════════════════════════════════════════════════════
// VOUCHERS
// ═══════════════════════════════════════════════════════════
function VouchersScreen() {
  const vouchers = [
    {
      ref: 'VCH-26041',
      customer: 'JT International',
      amount: 'S$ 250.00',
      status: 'redeemed' as const,
    },
    {
      ref: 'VCH-26042',
      customer: 'Teckwah Logistics',
      amount: 'S$ 480.00',
      status: 'issued' as const,
    },
    {
      ref: 'VCH-26043',
      customer: 'Samsung SDS Asia',
      amount: 'S$ 120.00',
      status: 'sent' as const,
    },
    {
      ref: 'VCH-26044',
      customer: 'Ang Mo Kio Industrial',
      amount: 'S$ 1,250.00',
      status: 'issued' as const,
    },
    {
      ref: 'VCH-26045',
      customer: 'Penta Ocean',
      amount: 'S$ 320.00',
      status: 'sent' as const,
    },
  ];

  return (
    <>
      <header className="px-5 pb-3 pt-2">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[#111213]">
              Vouchers
            </h1>
            <p
              className="mt-1 text-[13px] text-[#46474A]"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              <span className="font-semibold text-[#111213]">S$ 3,250</span> total issued today
            </p>
          </div>
          <button type="button" aria-label="Add voucher" className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-[#FFCB52] to-[#F8B324] shadow-[0_6px_18px_rgba(248,179,36,0.45)] transition active:scale-95">
            <PlusIcon />
          </button>
        </div>
      </header>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-2.5 px-5 pt-1">
        <StatTile label="Issued" value="12" sub="+4 vs yesterday" tone="gold" />
        <StatTile label="Redeemed" value="03" sub="25% rate" tone="green" />
      </div>

      {/* Segmented */}
      <div className="px-5 pt-3">
        <div className="flex items-center gap-1 rounded-full border border-white/60 bg-white/40 p-1 backdrop-blur-xl shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
          <SegmentButton label="ALL" count="15" active />
          <SegmentButton label="RECOVERY" count="08" />
          <SegmentButton label="EXCHANGE" count="07" />
        </div>
      </div>

      {/* Rows */}
      <div className="mt-3 flex-1 overflow-hidden px-5 pb-28">
        <div className="space-y-2.5">
          {vouchers.map((v) => (
            <VoucherRow key={v.ref} {...v} />
          ))}
        </div>
      </div>
    </>
  );
}

function VoucherRow({
  ref,
  customer,
  amount,
  status,
}: {
  ref: string;
  customer: string;
  amount: string;
  status: 'issued' | 'sent' | 'redeemed';
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/60 bg-white/50 px-3 py-3 backdrop-blur-xl shadow-[0_4px_18px_rgba(17,18,19,0.04)] transition active:scale-[0.99]">
      <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-white/80 to-white/30 ring-1 ring-white/70">
        <VoucherIcon />
      </div>
      <div className="min-w-0 flex-1">
        <p
          className="text-[10.5px] uppercase tracking-wide text-[#46474A]/70"
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
        >
          {ref}
        </p>
        <p className="truncate text-[14.5px] font-semibold tracking-tight text-[#111213]">
          {customer}
        </p>
        <div className="mt-0.5">
          <VoucherStatusPill status={status} />
        </div>
      </div>
      <p
        className="shrink-0 text-[15px] font-semibold tracking-tight text-[#111213]"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {amount}
      </p>
    </div>
  );
}

function VoucherStatusPill({ status }: { status: 'issued' | 'sent' | 'redeemed' }) {
  const styles: Record<typeof status, { bg: string; shadow: string; text: string; label: string }> =
    {
      issued: {
        bg: 'bg-gradient-to-br from-[#FFCB52] to-[#F8B324]',
        shadow: 'shadow-[0_3px_8px_rgba(248,179,36,0.3)]',
        text: 'text-[#3a2900]',
        label: 'Issued',
      },
      sent: {
        bg: 'bg-gradient-to-br from-[#6DA6F7] to-[#3B82F6]',
        shadow: 'shadow-[0_3px_8px_rgba(59,130,246,0.3)]',
        text: 'text-white',
        label: 'Sent',
      },
      redeemed: {
        bg: 'bg-gradient-to-br from-[#45C677] to-[#1F9D55]',
        shadow: 'shadow-[0_3px_8px_rgba(31,157,85,0.3)]',
        text: 'text-white',
        label: 'Redeemed',
      },
    };
  const s = styles[status];
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ${s.bg} ${s.shadow} ${s.text}`}
    >
      {s.label}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════
// CUSTOMER CHARGES
// ═══════════════════════════════════════════════════════════
function ChargesScreen() {
  const charges = [
    {
      ref: 'CHG-08891',
      customer: 'JT International',
      category: 'Damage',
      amount: 'S$ 480.00',
      status: 'sent' as const,
    },
    {
      ref: 'CHG-08892',
      customer: 'Teckwah Logistics',
      category: 'Cleaning',
      amount: 'S$ 90.00',
      status: 'paid' as const,
    },
    {
      ref: 'CHG-08893',
      customer: 'Samsung SDS Asia',
      category: 'Late Return',
      amount: 'S$ 220.00',
      status: 'draft' as const,
    },
    {
      ref: 'CHG-08894',
      customer: 'Ang Mo Kio Industrial',
      category: 'Damage',
      amount: 'S$ 1,820.00',
      status: 'sent' as const,
    },
    {
      ref: 'CHG-08895',
      customer: 'Penta Ocean',
      category: 'Toll',
      amount: 'S$ 48.50',
      status: 'waived' as const,
    },
  ];

  return (
    <>
      <header className="px-5 pb-3 pt-2">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[#111213]">
              Charges
            </h1>
            <p className="mt-1 text-[13px] text-[#46474A]">
              <span className="font-semibold text-[#111213]">5</span> awaiting payment
            </p>
          </div>
          <button type="button" aria-label="Filter charges" className="grid size-11 place-items-center rounded-2xl border border-white/60 bg-white/40 backdrop-blur-xl shadow-[0_4px_16px_rgba(0,0,0,0.04)] transition active:scale-95">
            <FilterIcon />
          </button>
        </div>
      </header>

      {/* 2x2 stat grid */}
      <div className="grid grid-cols-2 gap-2.5 px-5 pt-1">
        <StatTile label="Draft" value="04" sub="↑ 12%" tone="neutral" />
        <StatTile label="Sent" value="11" sub="↑ 03%" tone="blue" />
        <StatTile label="Paid" value="38" sub="↑ 18%" tone="green" />
        <StatTile label="Waived" value="02" sub="↓ 02%" tone="rose" />
      </div>

      {/* Segmented */}
      <div className="px-5 pt-3">
        <div className="flex items-center gap-1 rounded-full border border-white/60 bg-white/40 p-1 backdrop-blur-xl shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
          <SegmentButton label="ALL" count="55" active />
          <SegmentButton label="SENT" count="11" />
          <SegmentButton label="PAID" count="38" />
        </div>
      </div>

      {/* Rows */}
      <div className="mt-3 flex-1 overflow-hidden px-5 pb-28">
        <div className="space-y-2.5">
          {charges.map((c) => (
            <ChargeRow key={c.ref} {...c} />
          ))}
        </div>
      </div>
    </>
  );
}

function ChargeRow({
  ref,
  customer,
  category,
  amount,
  status,
}: {
  ref: string;
  customer: string;
  category: string;
  amount: string;
  status: 'draft' | 'sent' | 'paid' | 'waived';
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/60 bg-white/50 px-3 py-3 backdrop-blur-xl shadow-[0_4px_18px_rgba(17,18,19,0.04)] transition active:scale-[0.99]">
      <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-white/80 to-white/30 ring-1 ring-white/70">
        <ReceiptIcon />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p
            className="text-[10.5px] uppercase tracking-wide text-[#46474A]/70"
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
          >
            {ref}
          </p>
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#DCAE2C]">
            {category}
          </p>
        </div>
        <p className="truncate text-[14.5px] font-semibold tracking-tight text-[#111213]">
          {customer}
        </p>
        <div className="mt-0.5">
          <ChargeStatusPill status={status} />
        </div>
      </div>
      <p
        className="shrink-0 text-[15px] font-semibold tracking-tight text-[#111213]"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {amount}
      </p>
    </div>
  );
}

function ChargeStatusPill({ status }: { status: 'draft' | 'sent' | 'paid' | 'waived' }) {
  const styles: Record<typeof status, { bg: string; shadow: string; text: string; label: string }> =
    {
      draft: {
        bg: 'bg-gradient-to-br from-[#D8DAE0] to-[#A3A6B0]',
        shadow: 'shadow-[0_3px_8px_rgba(70,71,74,0.2)]',
        text: 'text-white',
        label: 'Draft',
      },
      sent: {
        bg: 'bg-gradient-to-br from-[#6DA6F7] to-[#3B82F6]',
        shadow: 'shadow-[0_3px_8px_rgba(59,130,246,0.3)]',
        text: 'text-white',
        label: 'Sent',
      },
      paid: {
        bg: 'bg-gradient-to-br from-[#45C677] to-[#1F9D55]',
        shadow: 'shadow-[0_3px_8px_rgba(31,157,85,0.3)]',
        text: 'text-white',
        label: 'Paid',
      },
      waived: {
        bg: 'bg-gradient-to-br from-[#FF8FA3] to-[#E03A6A]',
        shadow: 'shadow-[0_3px_8px_rgba(224,58,106,0.3)]',
        text: 'text-white',
        label: 'Waived',
      },
    };
  const s = styles[status];
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ${s.bg} ${s.shadow} ${s.text}`}
    >
      {s.label}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════
// Shared bits
// ═══════════════════════════════════════════════════════════
function SegmentButton({
  label,
  count,
  active = false,
}: {
  label: string;
  count: string;
  active?: boolean;
}) {
  if (active) {
    return (
      <button type="button" className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-br from-[#FFCB52] to-[#F8B324] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#2a1f00] shadow-[0_4px_12px_rgba(248,179,36,0.4)]">
        <span>{label}</span>
        <span
          className="rounded-full bg-white/40 px-1.5 py-px text-[9.5px]"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {count}
        </span>
      </button>
    );
  }
  return (
    <button type="button" className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#46474A] transition active:bg-white/40">
      <span>{label}</span>
      <span
        className="text-[9.5px] text-[#46474A]/70"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {count}
      </span>
    </button>
  );
}

type Tone = 'gold' | 'green' | 'blue' | 'rose' | 'neutral';

function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone: Tone;
}) {
  const accents: Record<Tone, string> = {
    gold: 'text-[#DCAE2C]',
    green: 'text-[#1F9D55]',
    blue: 'text-[#3B82F6]',
    rose: 'text-[#E03A6A]',
    neutral: 'text-[#46474A]',
  };
  const halo: Record<Tone, string> = {
    gold: 'bg-amber-300/30',
    green: 'bg-emerald-300/25',
    blue: 'bg-sky-300/25',
    rose: 'bg-rose-300/25',
    neutral: 'bg-slate-300/25',
  };
  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/60 bg-white/45 p-3.5 backdrop-blur-xl shadow-[0_6px_22px_rgba(17,18,19,0.05)]">
      <div className={`absolute -right-6 -top-6 size-20 rounded-full blur-2xl ${halo[tone]}`} />
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#46474A]">
        {label}
      </p>
      <p
        className="mt-1 text-[26px] font-semibold leading-none tracking-tight text-[#111213]"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {value}
      </p>
      <p className={`mt-1 text-[10.5px] font-medium ${accents[tone]}`}>{sub}</p>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Tab bar
// ═══════════════════════════════════════════════════════════
type TabKey = 'home' | 'recovery' | 'jobs' | 'me';

function TabBar({ activeKey }: { activeKey: TabKey }) {
  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'home', label: 'Home', icon: <HomeIcon /> },
    { key: 'recovery', label: 'Recovery', icon: <TowIcon /> },
    { key: 'jobs', label: 'Jobs', icon: <JobsIcon /> },
    { key: 'me', label: 'Me', icon: <UserIcon /> },
  ];
  return (
    <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      <div className="relative flex items-center gap-1 rounded-full border border-white/60 bg-white/55 px-2 py-2 backdrop-blur-2xl shadow-[0_12px_36px_rgba(17,18,19,0.18)]">
        {tabs.map((t) => {
          const isActive = t.key === activeKey;
          return (
            <button
              key={t.key}
              type="button"
              className={`relative flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-semibold transition ${
                isActive ? 'text-[#2a1f00]' : 'text-[#46474A]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden
                  className="absolute inset-0 -z-10 rounded-full bg-gradient-to-br from-[#FFCB52] to-[#F8B324] shadow-[0_6px_16px_rgba(248,179,36,0.45)]"
                />
              )}
              <span className="grid size-5 place-items-center">{t.icon}</span>
              {isActive && <span>{t.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Inline SVGs (currentColor)
// ═══════════════════════════════════════════════════════════
function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#46474A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
function PlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2a1f00" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
function FilterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M6 12h12M10 18h4" />
    </svg>
  );
}
function VehicleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111213" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 13.5 4.6 9a2 2 0 0 1 1.9-1.3h11a2 2 0 0 1 1.9 1.3L21 13.5" />
      <path d="M3 13.5h18v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <circle cx="7.5" cy="16.5" r="1.1" fill="#111213" />
      <circle cx="16.5" cy="16.5" r="1.1" fill="#111213" />
    </svg>
  );
}
function VoucherIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111213" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4z" />
      <path d="M12 6v2M12 11v2M12 16v2" />
    </svg>
  );
}
function ReceiptIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111213" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3h12v18l-2.5-1.5L13 21l-2.5-1.5L8 21 6 19.5z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  );
}
function HomeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </svg>
  );
}
function TowIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 17h2a2 2 0 1 0 4 0h6a2 2 0 1 0 4 0h2v-4l-2-2h-3V7H8l-3 3H2z" />
      <circle cx="6" cy="17" r="1.4" fill="currentColor" />
      <circle cx="16" cy="17" r="1.4" fill="currentColor" />
    </svg>
  );
}
function JobsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 4v5M16 4v5" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}
function SignalIcon() {
  return (
    <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
      <rect x="0" y="7" width="2.5" height="4" rx="0.5" />
      <rect x="4" y="5" width="2.5" height="6" rx="0.5" />
      <rect x="8" y="3" width="2.5" height="8" rx="0.5" />
      <rect x="12" y="0" width="2.5" height="11" rx="0.5" />
    </svg>
  );
}
function WifiIcon() {
  return (
    <svg width="15" height="11" viewBox="0 0 15 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 4a10 10 0 0 1 13 0" />
      <path d="M3 6.5a7 7 0 0 1 9 0" />
      <path d="M5.5 9a3.5 3.5 0 0 1 4 0" />
    </svg>
  );
}
function BatteryIcon() {
  return (
    <svg width="26" height="12" viewBox="0 0 26 12" fill="none">
      <rect x="0.5" y="0.5" width="22" height="11" rx="3" stroke="currentColor" strokeOpacity="0.5" />
      <rect x="2" y="2" width="19" height="8" rx="1.5" fill="currentColor" />
      <rect x="23.5" y="4" width="2" height="4" rx="0.7" fill="currentColor" fillOpacity="0.5" />
    </svg>
  );
}
