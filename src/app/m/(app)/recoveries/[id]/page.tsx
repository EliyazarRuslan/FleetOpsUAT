'use client';

import { useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Image from 'next/image';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import DispatchTowSheet from '@/components/mobile/DispatchTowSheet';
import IssueVoucherSheet from '@/components/mobile/IssueVoucherSheet';
import AssignSrtSheet from '@/components/mobile/AssignSrtSheet';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { formatDateTime } from '@/lib/mobile/format';
import { cn } from '@/lib/utils';
import type { RecoveryDetailDto } from '@/lib/mobile/types';

/** Detail-page view of the DTO: the API also returns the source detailing ref. */
type RecoveryDetail = RecoveryDetailDto & {
  detailId?: string | null;
  /** Source detailing job — opens the Recoveries Form (claims live there). */
  sourceJobId?: string | null;
};

/**
 * Recovery Detail screen — mobile-web console.
 *
 * Mirrors the native Android RecoveryDetailScreen / RecoveryDetailSections.kt:
 *  - HeaderCard: large plate/vehicle number, model, vehicleClass, status chip, URGENT chip
 *  - CustomerCard: name + tappable phone (tel: link)
 *  - IncidentCard: summary, location, incidentType badge, severity, reportedAt
 *  - AssignmentCard: reportedByName, assignedToName, assignedCce, recoveryTeam,
 *                    recoveryStatus, claimType, appointmentAt, resolvedAt
 *  - TowCard: activeTowDispatch details, towVendor, onsiteVendor
 *  - VouchersBadge: count badge
 *  - PhotosRow: horizontal scroll thumbnails
 *  - ActionsRow: Dispatch Tow (primary) + Issue Voucher (command) buttons
 */
export default function RecoveryDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();

  const [showDispatchSheet, setShowDispatchSheet] = useState(false);
  const [showVoucherSheet, setShowVoucherSheet] = useState(false);
  const [showAssignSheet, setShowAssignSheet] = useState(false);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<
    RecoveryDetail,
    Error
  >({
    queryKey: ['mobile-recovery', id],
    queryFn: ({ signal }) =>
      mobileApi.get<RecoveryDetail>(`/api/mobile/recoveries/${id}`, signal),
    enabled: Boolean(id),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleBack = useCallback(() => router.back(), [router]);

  const handleSheetSuccess = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['mobile-recovery', id] });
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); callback re-created when queryClient/id change
  }, [queryClient, id]);

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title={data?.vehiclePlate ?? data?.vehicleNumber ?? 'Recovery'}
        leading={<MobileBackButton onClick={handleBack} />}
        actions={
          <MobileHeaderAction
            onClick={() => void refetch()}
            disabled={isFetching}
            label="Refresh"
          >
            <RefreshIcon spinning={isFetching} />
          </MobileHeaderAction>
        }
      />

      {/* body */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError || !data ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load recovery"
              description={
                error instanceof Error ? error.message : 'Recovery not found'
              }
              action={
                <Button variant="command" size="sm" onClick={() => void refetch()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <div className="flex flex-col gap-0 pb-8">
            <HeaderCard detail={data} />
            <CustomerCard detail={data} />
            <IncidentCard detail={data} />
            <AssignmentCard detail={data} />
            <TowCard detail={data} />
            <VouchersBadge count={data.vouchersIssued} />
            <PhotosRow photos={data.photos} />
            <ActionsRow
              onDispatchTow={() => setShowDispatchSheet(true)}
              onIssueVoucher={() => setShowVoucherSheet(true)}
              onAssignSrt={() => setShowAssignSheet(true)}
              onOpenForm={
                data.sourceJobId
                  ? () => router.push(`/m/assignments/detailing/${data.sourceJobId}`)
                  : undefined
              }
            />
          </div>
        )}
      </div>

      {/* Bottom sheets */}
      <DispatchTowSheet
        isOpen={showDispatchSheet}
        onClose={() => setShowDispatchSheet(false)}
        recoveryId={id}
        vehicleLabel={data?.vehiclePlate ?? data?.vehicleNumber ?? ''}
        customerLabel={data?.customerName ?? ''}
        onSuccess={handleSheetSuccess}
      />
      <IssueVoucherSheet
        isOpen={showVoucherSheet}
        onClose={() => setShowVoucherSheet(false)}
        recoveryId={id}
        vehicleLabel={data?.vehiclePlate ?? data?.vehicleNumber ?? ''}
        customerLabel={data?.customerName ?? ''}
        onSuccess={handleSheetSuccess}
      />
      <AssignSrtSheet
        isOpen={showAssignSheet}
        onClose={() => setShowAssignSheet(false)}
        recoveryId={id}
        vehicleLabel={data?.vehiclePlate ?? data?.vehicleNumber ?? ''}
        currentAssigneeName={data?.assignedToName}
        onSuccess={handleSheetSuccess}
      />
    </div>
  );
}

// ── Card atoms ────────────────────────────────────────────────────────────────

function SectionCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn('card mx-4 my-1.5 px-4 py-3', className)}
    >
      {children}
    </div>
  );
}

function SectionLabel({ text }: { text: string }) {
  return (
    <p className="crm-caption mb-1.5">{text}</p>
  );
}

function LabelValueRow({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <span className="shrink-0 text-xs text-neutral-400">{label}</span>
      <span className="text-right text-xs font-medium text-neutral-800">{value}</span>
    </div>
  );
}

// ── Section cards ─────────────────────────────────────────────────────────────

function HeaderCard({ detail }: { detail: RecoveryDetail }) {
  const isUrgent = detail.urgency?.toUpperCase() === 'URGENT';
  // The plate already titles MobileHeader — lead with who this recovery is for
  // (falling back to the incident summary) instead of repeating it.
  const heading = detail.customerName ?? detail.summary;
  const vehicleLine = [detail.vehicleModel, detail.vehicleClass].filter(Boolean).join(' · ');
  return (
    <SectionCard className="mt-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {detail.detailId && (
            <p className="truncate font-mono text-[11px] text-neutral-400">{detail.detailId}</p>
          )}
          <p className="line-clamp-2 text-lg font-semibold text-neutral-900">{heading}</p>
          {vehicleLine && <p className="text-sm text-neutral-500">{vehicleLine}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusBadge status={detail.status} />
          {isUrgent && <StatusBadge status="URGENT" tone="danger" />}
        </div>
      </div>
    </SectionCard>
  );
}

function CustomerCard({ detail }: { detail: RecoveryDetailDto }) {
  // The name now heads the card above — this card is the contact affordance.
  if (!detail.customerPhone) return null;
  return (
    <SectionCard>
      <SectionLabel text="Customer" />
      {detail.customerPhone && (
        <a
          href={`tel:${detail.customerPhone}`}
          className="inline-flex flex-col py-1"
          aria-label={`Call ${detail.customerPhone}`}
        >
          <span className="font-mono text-sm text-[var(--color-primary-dark)]">
            {detail.customerPhone}
          </span>
          <span className="text-xs text-[var(--color-primary-dark)]">Tap to call</span>
        </a>
      )}
    </SectionCard>
  );
}

function IncidentCard({ detail }: { detail: RecoveryDetailDto }) {
  return (
    <SectionCard>
      <SectionLabel text="Incident" />
      <p className="mb-2 text-sm text-neutral-800">{detail.summary}</p>
      {detail.location && (
        <div className="mb-2 flex items-start gap-1.5 text-xs text-neutral-500">
          <LocationIcon />
          <span>{detail.location}</span>
        </div>
      )}
      {detail.incidentType && (
        <div className="mb-2">
          <StatusBadge
            status={detail.incidentType}
            tone={incidentTone(detail.incidentType)}
            size="sm"
          />
        </div>
      )}
      <LabelValueRow label="Reported" value={formatDateTime(detail.reportedAt)} />
      <LabelValueRow label="Severity" value={detail.severity} />
    </SectionCard>
  );
}

function AssignmentCard({ detail }: { detail: RecoveryDetailDto }) {
  // Eight flat rows read as one undifferentiated block — cluster them so the
  // card scans as who / what / how it ended.
  const clusters: { title: string; rows: [string, string | null | undefined][] }[] = [
    {
      title: 'People',
      rows: [
        ['Reported by', detail.reportedByName],
        ['Assigned to', detail.assignedToName],
        ['CCE', detail.assignedCce],
        ['Recovery team', detail.recoveryTeam],
      ],
    },
    {
      title: 'Recovery',
      rows: [
        ['Recovery status', detail.recoveryStatus],
        ['Claim type', detail.claimType],
      ],
    },
    {
      title: 'Outcome',
      rows: [
        ['Appointment', formatDateTime(detail.appointmentAt)],
        ['Resolved', formatDateTime(detail.resolvedAt)],
      ],
    },
  ];
  const shown = clusters
    .map((c) => ({ ...c, rows: c.rows.filter(([, v]) => Boolean(v)) }))
    .filter((c) => c.rows.length > 0);
  if (shown.length === 0) return null;
  return (
    <SectionCard>
      <SectionLabel text="Assignment" />
      <div className="flex flex-col gap-3">
        {shown.map((cluster) => (
          <div key={cluster.title}>
            <p className="mb-0.5 text-[11px] font-semibold text-neutral-500">{cluster.title}</p>
            {cluster.rows.map(([label, value]) => (
              <LabelValueRow key={label} label={label} value={value} />
            ))}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

function TowCard({ detail }: { detail: RecoveryDetailDto }) {
  const { activeTowDispatch: dispatch, towRequired, towVendor, onsiteVendor } = detail;
  if (!dispatch && !towRequired) return null;
  return (
    <SectionCard>
      <SectionLabel text="Tow" />
      {dispatch ? (
        <div className="mb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TruckIcon />
              <div>
                <p className="text-sm font-semibold text-neutral-900">
                  {dispatch.vendorName ?? 'Vendor TBD'}
                </p>
                <p className="text-xs text-neutral-400">
                  Requested {formatDateTime(dispatch.requestedAt)}
                </p>
              </div>
            </div>
            <StatusBadge status={dispatch.status} size="sm" />
          </div>
          {dispatch.arrivedAt && (
            <LabelValueRow label="Arrived" value={formatDateTime(dispatch.arrivedAt)} />
          )}
        </div>
      ) : (
        <p className="mb-2 text-sm text-neutral-600">Tow required — none dispatched</p>
      )}
      <LabelValueRow label="Preferred vendor" value={towVendor} />
      <LabelValueRow label="On-site vendor" value={onsiteVendor} />
    </SectionCard>
  );
}

function VouchersBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <SectionCard>
      <div className="flex items-center gap-2">
        <StatusBadge tone="info" size="sm">
          {count} {count === 1 ? 'VOUCHER' : 'VOUCHERS'}
        </StatusBadge>
        <span className="text-xs text-neutral-500">issued for this recovery</span>
      </div>
    </SectionCard>
  );
}

function PhotosRow({ photos }: { photos: RecoveryDetailDto['photos'] }) {
  if (!photos.length) return null;
  return (
    <SectionCard>
      <SectionLabel text={`Photos (${photos.length})`} />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((photo) => (
          <div
            key={photo.id}
            className="relative size-18 shrink-0 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100"
            style={{ width: 72, height: 72 }}
          >
            <Image
              src={photo.url}
              alt={`Photo ${photo.id}`}
              fill
              sizes="72px"
              className="object-cover"
              onError={(e) => {
                const target = e.currentTarget;
                target.style.display = 'none';
              }}
            />
            {/* Fallback filename label when img fails or while loading */}
            <span className="absolute inset-0 flex items-center justify-center font-mono text-[9px] text-neutral-400">
              {photo.url.split('/').pop()?.slice(0, 8) ?? '—'}
            </span>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

function ActionsRow({
  onDispatchTow,
  onIssueVoucher,
  onAssignSrt,
  onOpenForm,
}: {
  onDispatchTow: () => void;
  onIssueVoucher: () => void;
  onAssignSrt: () => void;
  /** Opens the Recoveries Form (source detailing job) — claims / trip
   *  allowance / the SRT incentive live there. Absent = no source job. */
  onOpenForm?: () => void;
}) {
  // Three md buttons abreast wrap their labels on a 375px screen — the two
  // incident actions stay paired, assignment sits on its own full-width row.
  return (
    <div className="mx-4 mt-2 flex flex-col gap-3">
      {onOpenForm && (
        <Button
          variant="primary"
          size="md"
          className="w-full"
          onClick={onOpenForm}
          icon={<ClipboardIcon />}
        >
          Recoveries Form
        </Button>
      )}
      <div className="flex gap-3">
        <Button
          variant="primary"
          size="md"
          className="flex-1"
          onClick={onDispatchTow}
          icon={<TruckIcon />}
        >
          Dispatch Tow
        </Button>
        <Button
          variant="command"
          size="md"
          className="flex-1"
          onClick={onIssueVoucher}
          icon={<TicketIcon />}
        >
          Issue Voucher
        </Button>
      </div>
      <Button
        variant="command"
        size="md"
        className="w-full"
        onClick={onAssignSrt}
        icon={<UserIcon />}
      >
        Assign SRT
      </Button>
    </div>
  );
}

// ── Tone helpers ──────────────────────────────────────────────────────────────

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

function incidentTone(tag: string): Tone | undefined {
  const u = tag.trim().toUpperCase();
  if (u === 'ACCIDENT') return 'danger';
  if (u === 'BREAKDOWN') return 'warning';
  return undefined;
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={cn('size-5', spinning && 'animate-spin')}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </svg>
  );
}

function LocationIcon() {
  return (
    <svg className="mt-0.5 size-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

function ClipboardIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
    </svg>
  );
}

function TruckIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10l2-2h8zM13 8h4l3 6v2h-1M13 8v8" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  );
}

function TicketIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
    </svg>
  );
}
