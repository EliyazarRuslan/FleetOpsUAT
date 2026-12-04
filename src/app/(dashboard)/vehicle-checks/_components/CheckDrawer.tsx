'use client';

import Dialog from '@/components/ui/Dialog';
import ErrorState from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import { useVehicleCheck } from '../_lib/api';
import { mapsHref, ROLE_LABEL } from '../_lib/format';
import type { VehicleCheckDetail } from '../_lib/types';
import CheckDetailBody from './CheckDetailBody';

interface CheckDrawerProps {
  id: string | null;
  onClose: () => void;
  /** Open another check (the baseline) in the same drawer. */
  onOpenCheck: (id: string) => void;
}

const TITLE_ID = 'vehicle-check-title';

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="interactive shrink-0 rounded-md p-1 text-[var(--color-band-fg-muted)] hover:text-[var(--color-band-fg)]"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

function GpsLink({ gps }: { gps: VehicleCheckDetail['condition']['gps'] }) {
  if (gps.status !== 'OK' || gps.lat == null || gps.lng == null) {
    return <span className="text-xs text-[var(--color-band-fg-muted)]">GPS {gps.status === 'DENIED' ? 'denied' : 'unavailable'}</span>;
  }
  return (
    <a
      href={mapsHref(gps.lat, gps.lng)}
      target="_blank"
      rel="noopener noreferrer"
      className="interactive rounded-sm text-xs font-medium text-[var(--color-primary-accessible)] underline underline-offset-2 hover:text-[var(--color-primary-accessible-hover)]"
    >
      GPS {gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}{gps.accuracyM != null ? ` ±${gps.accuracyM} m` : ''}
    </a>
  );
}

function VoucherBadge({ voucher }: { voucher: NonNullable<VehicleCheckDetail['voucher']> }) {
  const signed = voucher.status === 'SIGNED';
  return (
    <StatusBadge tone={signed ? 'success' : 'neutral'} size="sm">
      {voucher.voucherNo} · {signed ? 'Signed' : voucher.status.toLowerCase()}
    </StatusBadge>
  );
}

/** Lock, voucher and GPS state under the plate. */
function HeaderStatus({ detail }: { detail: VehicleCheckDetail }) {
  const c = detail.condition;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {c.lockedAt
        ? <StatusBadge tone="success" size="sm">Locked {fmtSgDateTime(c.lockedAt)}</StatusBadge>
        : <StatusBadge tone="warning" size="sm">Not locked</StatusBadge>}
      {detail.voucher && <VoucherBadge voucher={detail.voucher} />}
      <GpsLink gps={c.gps} />
    </div>
  );
}

function captionOf(c: VehicleCheckDetail['condition']): string {
  // capturedAt is the phone's clock; photo evidence times (server) are on each photo.
  const deviceTime = fmtSgDateTime(c.capturedAt);
  return [deviceTime ? `Device time ${deviceTime}` : 'Time unknown', c.inspectorName, c.agreementNo ? `Agreement ${c.agreementNo}` : null]
    .filter(Boolean)
    .join(' · ');
}

/** Modal head band (light inside the dashboard theme) with the gold accent: what was checked, when, by whom, and whether it is final. */
function HeaderBand({ detail, onClose }: { detail: VehicleCheckDetail | undefined; onClose: () => void }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-6 py-5 text-[var(--color-band-fg)]">
      <div className="min-w-0">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
          {detail ? ROLE_LABEL[detail.condition.role] : 'Vehicle check'}
        </p>
        <h2 id={TITLE_ID} className="mt-1 text-2xl font-semibold tabular-nums">{detail?.condition.vehicleNumber ?? 'Loading…'}</h2>
        {detail && <p className="mt-1 text-sm text-[var(--color-band-fg-muted)]">{captionOf(detail.condition)}</p>}
        {detail && <HeaderStatus detail={detail} />}
      </div>
      <CloseButton onClose={onClose} />
    </header>
  );
}

function DrawerSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-6" aria-hidden>
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-5 w-1/3 rounded-sm" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}

/**
 * Detail drawer for one check. Uses the shared Dialog (focus trap, Escape,
 * focus returns to the row that opened it, inert background).
 */
export default function CheckDrawer({ id, onClose, onOpenCheck }: CheckDrawerProps) {
  const { data, isLoading, isError, error, refetch } = useVehicleCheck(id);
  return (
    <Dialog isOpen={id !== null} onClose={onClose} variant="drawer-right" size="xl" ariaLabelledBy={TITLE_ID} className="dashboard-theme bg-[var(--color-surface)]">
      <HeaderBand detail={data} onClose={onClose} />
      <div className="flex-1 overflow-y-auto">
        {isLoading && <DrawerSkeleton />}
        {isError && <div className="p-6"><ErrorState what="this vehicle check" error={error} onRetry={refetch} /></div>}
        {data && <CheckDetailBody flat detail={data} onOpenCheck={onOpenCheck} />}
      </div>
    </Dialog>
  );
}
