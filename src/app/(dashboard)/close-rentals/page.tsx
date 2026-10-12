'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Button from '@/components/ui/Button';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { formatDate } from '@/lib/utils';
import CheckInModal from '../open-rentals/_components/CheckInModal';
import MovementHistory from '../open-rentals/_components/MovementHistory';
import { useRentalEvents, type RentalEvent } from '../open-rentals/_components/useRentalEvents';

interface CloseRentalJob {
  id: string;
  status: string;
  title: string;
  branchCode: string | null;
  coordinatorName: string | null;
  scheduledEndAt: string | null;
  createdAt: string;
  sourceVehicle: { vehicleNumber: string; model: string | null } | null;
}

interface JobsResponse {
  success: boolean;
  data?: CloseRentalJob[];
  error?: string;
}

/**
 * Derive whether a vehicle is currently "out" from its event log: the most
 * recent event is a check-out (no subsequent check-in).
 */
function deriveStatus(events: RentalEvent[]): 'out' | 'returned' | 'unknown' {
  if (events.length === 0) return 'unknown';
  // The contract does not specify ordering; sort newest-first defensively.
  const sorted = [...events].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const latest = sorted[0].eventType.toUpperCase();
  if (latest.includes('OUT')) return 'out';
  if (latest.includes('IN')) return 'returned';
  return 'unknown';
}

export default function CloseRentalsPage() {
  const { canDo, canEdit } = useModulePermissions('close-rentals');
  const searchParams = useSearchParams();
  const [searchInput, setSearchInput] = useState('');
  const [activeVehicle, setActiveVehicle] = useState<string | null>(null);
  const [checkInTarget, setCheckInTarget] = useState<string | null>(null);
  const [openRentalJobId, setOpenRentalJobId] = useState<string | null>(null);
  const [closeRentalFlow, setCloseRentalFlow] = useState(false);

  // react-doctor-disable-next-line react-doctor/no-cascading-set-state -- one-shot deep-link sync from URL params; React 18+ batches these setState calls into a single render, and the five states are owned/updated independently elsewhere (search box, check-in dialog), so merging them into a reducer would couple unrelated concerns
  useEffect(() => {
    const vehicle = searchParams.get('vehicle')?.trim();
    const jobId = searchParams.get('jobId')?.trim() || null;
    const autoCheckIn = searchParams.get('checkIn') === '1';
    if (!vehicle) return;

    const vn = vehicle.toUpperCase();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot URL-param sync, batched by React 18+
    setSearchInput(vn);
    setActiveVehicle(vn);
    if (autoCheckIn) {
      setCheckInTarget(vn);
      setOpenRentalJobId(jobId);
      setCloseRentalFlow(Boolean(jobId));
    }
  }, [searchParams]);

  // Best-effort list of vehicles currently out via a dedicated job type. The
  // endpoint may not exist yet (agent-rental-api builds concurrently) — we
  // treat any failure as "no list available" and fall back to vehicle search.
  const {
    data: jobsData,
    isError: jobsIsError,
  } = useQuery<JobsResponse>({
    queryKey: ['close-rentals'],
    queryFn: async () => {
      const res = await fetch('/api/jobs?jobType=CLOSE_RENTAL&status=IN_PROGRESS&limit=100');
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Failed to load');
      }
      const json = (await res.json()) as JobsResponse;
      if (!json.success) throw new Error(json.error || 'Failed to load');
      return json;
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const outJobs = useMemo(() => jobsData?.data ?? [], [jobsData]);

  // Movement history / status lookup for the searched vehicle.
  const { data: eventsData, isPending: eventsPending, isError: eventsError } = useRentalEvents(
    activeVehicle,
    activeVehicle !== null,
  );
  const events = useMemo(() => eventsData?.data ?? [], [eventsData]);
  const status = deriveStatus(events);

  const runSearch = () => {
    const vn = searchInput.trim().toUpperCase();
    setActiveVehicle(vn.length > 0 ? vn : null);
  };

  const statusBadge =
    status === 'out' ? <StatusBadge tone="info" size="sm">Currently out</StatusBadge>
      : status === 'returned' ? <StatusBadge tone="success" size="sm">Returned</StatusBadge>
        : <StatusBadge tone="neutral" size="sm">No record</StatusBadge>;

  return (
    <Page>
      <PageHeader
        title="Close rentals"
        description="Record customer returns and check in rental vehicles"
        actions={
          <ExportButton
              items={[{ type: 'close-rentals', label: 'Close rentals' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />
        }
      />

      {/* Vehicle lookup */}
      <section className="card p-5">
        <h2 className="text-sm font-semibold text-charcoal">Find a vehicle to check in</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Search by vehicle number to view its movement history and record a return.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); runSearch(); }}
        >
          <LookupCombobox
            kind="plate"
            id="close-rental-plate"
            label="Vehicle plate"
            className="min-w-[14rem] flex-1"
            allowFreeText
            value={searchInput}
            onChange={(plate) => setSearchInput(plate)}
            placeholder="e.g. SBA1234X"
          />
          <Button type="submit" disabled={searchInput.trim().length === 0}>Look up</Button>
        </form>

        {activeVehicle && (
          <div className="mt-5 border-t border-neutral-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap text-base font-semibold tabular-nums text-charcoal">{activeVehicle}</span>
                {!eventsPending && !eventsError && statusBadge}
              </div>
              <Button
                size="sm"
                onClick={() => setCheckInTarget(activeVehicle)}
                disabled={eventsPending || !canDo('check-in')}
                title={canDo('check-in') ? undefined : 'Not permitted for your role'}
              >
                Check in
              </Button>
            </div>
            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold text-neutral-500">
                Movement history
              </h3>
              <MovementHistory vehicleNumber={activeVehicle} />
            </div>
          </div>
        )}
      </section>

      {/* Vehicles currently out (best-effort job list) */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-charcoal">Vehicles currently out</h2>
        {jobsIsError ? (
          <ErrorInlineAlert message="Live rental list is unavailable. Use the vehicle lookup above to check in a return." />
        ) : outJobs.length === 0 ? (
          <EmptyState
            title="No open returns"
            description="No vehicles are currently flagged for return. Search above to check in any rental vehicle."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {outJobs.map((job) => (
              <OutVehicleCard
                key={job.id}
                job={job}
                onCheckIn={(vn) => setCheckInTarget(vn)}
                onView={(vn) => { setActiveVehicle(vn); setSearchInput(vn); }}
                canCheckIn={canDo('check-in')}
              />
            ))}
          </div>
        )}
      </section>

      <CheckInModal
        open={checkInTarget !== null}
        vehicleNumber={checkInTarget}
        openRentalJobId={openRentalJobId}
        moveToIdle={closeRentalFlow}
        onClose={() => {
          setCheckInTarget(null);
          setOpenRentalJobId(null);
          setCloseRentalFlow(false);
        }}
        invalidateKeys={[['close-rentals'], ['open-rentals']]}
        canEdit={canEdit}
        canConfirm={canDo('check-in')}
      />
    </Page>
  );
}

interface OutVehicleCardProps {
  job: CloseRentalJob;
  onCheckIn: (vehicleNumber: string) => void;
  onView: (vehicleNumber: string) => void;
  /** Access Control v2 gate for the 'check-in' action. Defaults to allow. */
  canCheckIn?: boolean;
}

function OutVehicleCard({ job, onCheckIn, onView, canCheckIn = true }: OutVehicleCardProps) {
  const vehicle = job.sourceVehicle?.vehicleNumber;
  const model = job.sourceVehicle?.model;

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-base font-semibold text-charcoal truncate">{job.title}</span>
        <StatusBadge status={job.status} size="sm" />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span><span className="font-semibold text-charcoal">Vehicle:</span> <span className="whitespace-nowrap">{vehicle ?? '—'}</span>{model ? ` · ${model}` : ''}</span>
        {job.branchCode && <span><span className="font-semibold">Branch:</span> {job.branchCode}</span>}
        {job.coordinatorName && <span><span className="font-semibold">Customer:</span> {job.coordinatorName}</span>}
        <span>Due: {job.scheduledEndAt ? formatDate(job.scheduledEndAt) : '—'}</span>
        <span>Created: {formatDate(job.createdAt)}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
        {vehicle ? (
          <>
            <Button
              size="sm"
              onClick={() => onCheckIn(vehicle)}
              disabled={!canCheckIn}
              title={canCheckIn ? undefined : 'Not permitted for your role'}
            >
              Check in
            </Button>
            <Button size="sm" variant="outline" onClick={() => onView(vehicle)}>View history</Button>
          </>
        ) : (
          <span className="text-xs text-neutral-400">No vehicle linked to this job.</span>
        )}
      </div>
    </div>
  );
}
