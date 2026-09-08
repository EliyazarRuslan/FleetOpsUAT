'use client';

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useRouter } from 'next/navigation';
import { recoveryDetailRoute } from '@/lib/mobile/routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import SectionHeader from '@/components/mobile/SectionHeader';
import { YesNoRadioRow } from '@/components/mobile/breakdown/FormControls';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { mobileApi } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import { submitOrQueue, type SubmitOutcome } from '@/lib/offline/submitOrQueue';
import { clearStableClientId, CLAIM_CLIENT_ID_TTL_MS } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import RecoveryCreatedPanel from './_components/RecoveryCreatedPanel';
import CustomerSection from './_components/CustomerSection';
import ErrorBox from './_components/ErrorBox';
import JobSection from './_components/JobSection';
import ScheduleClaimSection from './_components/ScheduleClaimSection';
import VehicleSection from './_components/VehicleSection';
import { useFleetPlates } from './_components/useFleetPlates';
import { todaySg } from '@/lib/sgTime';
import { overtimePairIncomplete } from '@/lib/overtime';
import { deriveTripAllowance } from '@/app/m/(app)/assignments/detailing/_components/tripAllowance';
import {
  canSubmitRecovery,
  cleanScopePairs,
  offlinePlateError,
  replacementToYesNo,
  splitRecoveryError,
} from './_components/submitHelpers';
import {
  EMPTY_FORM,
  type ClaimState,
  type CreateRecoveryPayload,
  type CreateRecoveryResponse,
  type FormState,
  type JobTypeOption,
  type ReplacementDecision,
  type ScopePair,
  type SrtRosterEntry,
  type VehicleLookup,
} from './_components/types';

/** SGT wall clock as "HH:mm" — formatter built once at module scope. */
const SG_CLOCK_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hour12: false,
});

const EMPTY_CLAIM = (): ClaimState => ({
  detailDate: todaySg(),
  startTime: SG_CLOCK_FMT.format(new Date()),
  numberOfDetail: '1',
  totalTripAllowance: '2',
  claim12: false,
  claim25: false,
  claim32: false,
  claim40: false,
  overtimeStart: '',
  overtimeEnd: '',
  overtimeReason: '',
});

/** Payload fields that simply carry a trimmed form value and drop out of the
 *  request when empty. */
const OPTIONAL_FIELDS = [
  'vehicleModel',
  'replacementVehicle',
  'replacementVehicleModel',
  'company',
  'customerName',
  'customerPhone',
  'location',
  'workshop',
  'jobPic',
  'remarks',
] as const satisfies readonly (keyof FormState & keyof CreateRecoveryPayload)[];

function optionalPayload(form: FormState): Partial<CreateRecoveryPayload> {
  const out: Record<string, string> = {};
  for (const key of OPTIONAL_FIELDS) {
    const value = form[key].trim();
    if (value) out[key] = value;
  }
  return out;
}

/** The offline cache only knows plate + model (see `FleetPlateSummary` — no
 *  customer/company data is persisted). A cache hit fills those two fields;
 *  company / customer name / OBU / fuel stay blank until a live lookup
 *  (online) fills them in — same as an unknown plate today. */
function toOfflineLookup(summary: FleetPlateSummary | undefined): VehicleLookup | null {
  if (!summary) return null;
  return {
    vehicleNumber: summary.vehicleNumber,
    vehicleModel: summary.vehicleModel,
    company: null,
    customerName: null,
    obuNumber: null,
    fuelType: null,
  };
}

/**
 * Fleet autofill — typing a plate looks it up (debounced) and fills model /
 * company / PIC contract holder plus the read-only OBU + fuel pair. Editable
 * fields are only written when the user hasn't touched them: a field is
 * overwritten when it is empty or still holds the previous lookup's value.
 *
 * Offline (or when the live lookup errors), the debounced plate is resolved
 * from the cached fleet-plate snapshot (`useFleetPlates`) instead — but that
 * cache holds no customer/company data (see `FleetPlateSummary`), so only
 * plate + model autofill offline; the PII fields fill in once back online.
 */
function useFleetAutofill(
  form: FormState,
  setForm: Dispatch<SetStateAction<FormState>>,
  online: boolean,
  lookupPlate: (plate: string) => FleetPlateSummary | undefined,
): void {
  const [plateQuery, setPlateQuery] = useState('');
  useEffect(() => {
    const plate = form.vehicleNumber.trim().toUpperCase();
    const timer = setTimeout(() => setPlateQuery(plate), 400);
    return () => clearTimeout(timer);
  }, [form.vehicleNumber]);

  const { data: fleetOnline, isError } = useQuery<VehicleLookup | null, Error>({
    queryKey: ['mobile-vehicle-lookup', plateQuery],
    queryFn: ({ signal }) =>
      mobileApi.get<VehicleLookup | null>(
        `/api/mobile/vehicle-lookup?plate=${encodeURIComponent(plateQuery)}`,
        signal,
      ),
    enabled: online && plateQuery.length >= 4,
    staleTime: 60 * 1000,
  });

  const fleet: VehicleLookup | null | undefined =
    plateQuery.length < 4
      ? undefined
      : online && !isError
        ? fleetOnline
        : toOfflineLookup(lookupPlate(plateQuery));

  const lastAutofill = useRef({ vehicleModel: '', company: '', customerName: '' });
  // Effect event: reads the latest form without re-running the effect on every
  // keystroke, and keeps the setForm updater pure (bookkeeping happens here).
  // `null` means the plate is not in the fleet master, which clears whatever
  // the previous plate autofilled.
  const applyFleet = useEffectEvent((data: VehicleLookup | null) => {
    const auto = lastAutofill.current;
    const patch: Partial<FormState> = {};
    for (const key of ['vehicleModel', 'company', 'customerName'] as const) {
      const incoming = data?.[key] ?? '';
      if (form[key].trim() === '' || form[key] === auto[key]) {
        patch[key] = incoming;
        auto[key] = incoming;
      }
    }
    // OBU + fuel type are display-only mirrors of the fleet record — nothing
    // types into them, so they always follow the lookup.
    for (const key of ['obuNumber', 'fuelType'] as const) {
      const incoming = data?.[key] ?? '';
      if (form[key] !== incoming) patch[key] = incoming;
    }
    if (Object.keys(patch).length > 0) setForm((prev) => ({ ...prev, ...patch }));
  });

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns FormState by design and this hook only patches untouched fields from the debounced fleet lookup; splitting field ownership into the hook would fork the form state
    if (fleet !== undefined) applyFleet(fleet);
  }, [fleet]);
}

/** Live connectivity flag. Lazily seeded from the navigator; the mobile shell
 *  renders a spinner until the client-side session check passes, so there is
 *  no SSR mismatch. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}

/** Assign-to dropdown state: the caller's own roster row is the default, and
 *  callers who aren't on the roster keep a real (re-selectable) "me" option
 *  rather than a disabled placeholder — picking it just omits the assignment. */
function useAssigneeOptions(
  roster: SrtRosterEntry[],
  userEmail: string | undefined,
  assigneePick: string | null,
): { assignee: string; assigneeOptions: { value: string; label: string }[] } {
  const selfEntry = useMemo(() => {
    const email = userEmail?.toLowerCase();
    if (!email) return undefined;
    return roster.find((r) => r.email.toLowerCase() === email);
  }, [roster, userEmail]);

  const assigneeOptions = useMemo(
    () => [
      ...(selfEntry ? [] : [{ value: '', label: 'Me (unlisted)' }]),
      ...roster.map((r) => ({
        value: r.mobileUserId,
        label: r.mobileUserId === selfEntry?.mobileUserId ? `${r.name} (me)` : r.name,
      })),
    ],
    [roster, selfEntry],
  );

  return { assignee: assigneePick ?? selfEntry?.mobileUserId ?? '', assigneeOptions };
}

/** GBCR workshop partner labels — suggestions for the visit-pair rows. */
function useWorkshopList(): string[] {
  const { data: workshops = [] } = useQuery<string[], Error>({
    queryKey: ['mobile-workshops'],
    queryFn: ({ signal }) => mobileApi.get<string[]>('/api/mobile/workshops', signal),
    staleTime: 5 * 60 * 1000,
  });
  return workshops;
}

// ── Page ─────────────────────────────────────────────────────────────────────

/**
 * New Recovery / Breakdown job capture — mobile-web console.
 *
 * Lets an SRT raise a job from the field instead of phoning it in. The JOB /
 * VEHICLE / CUSTOMER sections mirror the mobile Detailing Form so a CCR moving
 * between the two reads the same layout.
 *
 * Creation is offline-tolerant: the plate is checked against a cached fleet
 * snapshot (`useFleetPlates`) rather than the live server, and the submit
 * goes through `submitOrQueue` — sent immediately when online, queued
 * otherwise and created on replay. A plate the cache doesn't recognise is
 * still blocked client-side while offline (nothing to validate it against
 * yet); the server re-validates on replay regardless (see below).
 *
 * POST /api/mobile/recoveries → 404 unknown plate, 409 open job already
 * today (the plate+day duplicate check IS the idempotency guard for a
 * replayed queue item — the queue treats a 409 as success).
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
/** The confirmation screen's two shapes: a live-created job (server reference,
 *  replication status) or one saved to the offline queue (no reference yet —
 *  the plate stands in for it). */
type CreatedState =
  | { status: 'sent'; response: CreateRecoveryResponse }
  | { status: 'queued'; vehicleNumber: string };

export default function NewRecoveryPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();

  // Stable id for the offline queue entry only — the server has no client-id
  // field for this endpoint (the plate+day duplicate check is its dedupe
  // guard), so this never rides in the request body. It just keeps a remount
  // (e.g. Android killing the tab after a queued submit) from enqueueing a
  // second item under a fresh id. Cleared on any outcome, like the claim form.
  const clientRecoveryId = useStableClientId('recovery:new', CLAIM_CLIENT_ID_TTL_MS);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pairs, setPairsState] = useState<ScopePair[]>([{ workshop: '', scope: '' }]);
  const setPairs = (updater: (prev: ScopePair[]) => ScopePair[]) => setPairsState(updater);
  const [claim, setClaim] = useState<ClaimState>(() => EMPTY_CLAIM());
  const [replacement, setReplacement] = useState<ReplacementDecision | null>(null);
  /** null = untouched, so the roster default can still apply once it loads. */
  const [assigneePick, setAssigneePick] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedState | null>(null);

  function update<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateClaim<K extends keyof ClaimState>(key: K, value: ClaimState[K]) {
    setClaim((prev) => {
      const next = { ...prev, [key]: value };
      next.totalTripAllowance = deriveTripAllowance(next);
      return next;
    });
  }

  const online = useOnline();

  // ── Reference data ──────────────────────────────────────────────────────

  const { data: jobTypes = [] } = useQuery<JobTypeOption[], Error>({
    queryKey: ['mobile-job-types', 'RECOVERY'],
    queryFn: ({ signal }) =>
      mobileApi.get<JobTypeOption[]>('/api/mobile/job-types?category=RECOVERY', signal),
    staleTime: 5 * 60 * 1000,
  });

  const { data: roster = [] } = useQuery<SrtRosterEntry[], Error>({
    queryKey: ['mobile-srt-roster'],
    queryFn: ({ signal }) => mobileApi.get<SrtRosterEntry[]>('/api/mobile/srt-roster', signal),
    staleTime: 5 * 60 * 1000,
  });

  // GBCR workshop partners — the same admin-managed list the web planner uses.
  const workshops = useWorkshopList();

  // Cached fleet-plate snapshot — backs offline autofill and plate validation.
  const { plates: fleetPlates, lookup: lookupFleetPlate } = useFleetPlates();

  // Fleet autofill — plate → model / company / PIC holder / OBU / fuel.
  useFleetAutofill(form, setForm, online, lookupFleetPlate);

  const { assignee, assigneeOptions } = useAssigneeOptions(roster, user?.email, assigneePick);

  // Offline plate check — distinguishes "the fleet cache was never
  // downloaded" (nothing was actually checked) from "the cache has data and
  // doesn't recognise this plate" (the same rejection the server would give).
  const offlinePlateMessage = offlinePlateError({
    online,
    vehicleNumber: form.vehicleNumber,
    hasCachedPlates: fleetPlates.length > 0,
    plateKnown: Boolean(lookupFleetPlate(form.vehicleNumber)),
  });
  const plateBlocked = Boolean(offlinePlateMessage);

  // ── Submit ──────────────────────────────────────────────────────────────

  const { mutate, isPending, error, reset } = useMutation<
    SubmitOutcome<CreateRecoveryResponse>,
    Error,
    CreateRecoveryPayload
  >({
    // submitOrQueue decides network-vs-queue itself and must run while offline.
    networkMode: 'offlineFirst',
    mutationFn: (payload) =>
      submitOrQueue<CreateRecoveryResponse>({
        id: clientRecoveryId,
        url: '/api/mobile/recoveries',
        body: payload,
        kind: 'recovery-create',
      }),
    onSuccess: (outcome, payload) => {
      // Cleared on ANY outcome (sent or queued) — a queued item doesn't need
      // it (the plate+day check is the server's dedupe guard), and a sent one
      // no longer does either. Either way the next job gets a fresh id.
      clearStableClientId('recovery:new');
      if (outcome.status === 'sent') {
        void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
        setCreated({ status: 'sent', response: outcome.data });
        return;
      }
      // 'queued', or — unreachable here since this call never sets
      // conflictOn409 — 'conflict'. Either way nothing was created yet;
      // the queued-saved panel is the right fallback for both.
      setCreated({ status: 'queued', vehicleNumber: payload.vehicleNumber });
    },
  });

  const { cleanPairs, joinedScope } = cleanScopePairs(pairs);
  const otIncomplete = overtimePairIncomplete(claim.overtimeStart, claim.overtimeEnd);

  const canSubmit = canSubmitRecovery({
    vehicleNumber: form.vehicleNumber,
    joinedScope,
    replacement,
    otIncomplete,
    plateBlocked,
    isPending,
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || replacement === null) return;

    // Claim/OT values pre-fill the Recovery Form via the job's mobile draft —
    // the incentive claim itself is raised when the report is submitted.
    const draft: Record<string, string | boolean> = {
      numberOfDetail: claim.numberOfDetail,
      totalTripAllowance: claim.totalTripAllowance,
      claim12: claim.claim12,
      claim25: claim.claim25,
      claim32: claim.claim32,
      claim40: claim.claim40,
      ...(claim.overtimeStart ? { overtimeStart: claim.overtimeStart } : {}),
      ...(claim.overtimeEnd ? { overtimeEnd: claim.overtimeEnd } : {}),
      ...(claim.overtimeReason.trim() ? { overtimeReason: claim.overtimeReason.trim() } : {}),
    };

    mutate({
      vehicleNumber: form.vehicleNumber.trim(),
      scope: joinedScope,
      workshopScopes: cleanPairs,
      detailDate: claim.detailDate || undefined,
      startTime: claim.startTime || undefined,
      draft,
      replacementDecision: replacement,
      ...optionalPayload(form),
      ...(assignee ? { assignToMobileUserId: assignee } : {}),
    });
  }

  // A rejected plate belongs beside the plate field; everything else (duplicate
  // job, auth, server) surfaces next to the submit button. The offline
  // unknown-plate block takes priority — it's the reason submit is disabled
  // right now, whereas a server error is stale the moment the plate changes.
  const { vehicleError: serverVehicleError, submitError } = splitRecoveryError(error);
  const vehicleError = offlinePlateMessage || serverVehicleError;

  const backButton = <MobileBackButton onClick={() => router.back()} label="Go back" />;

  // ── Created ─────────────────────────────────────────────────────────────

  if (created) {
    const isQueued = created.status === 'queued';
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader title={isQueued ? 'Recovery Job Saved' : 'Recovery Job Created'} leading={backButton} />
        <RecoveryCreatedPanel
          reference={
            created.status === 'sent'
              ? (created.response.detailId ?? created.response.jobId)
              : created.vehicleNumber
          }
          replicated={created.status === 'sent' ? created.response.replicated : true}
          queued={isQueued}
          onView={() =>
            router.push(
              created.status === 'sent' && created.response.caseId
                ? recoveryDetailRoute(created.response.caseId)
                : '/m/recoveries',
            )
          }
        />
      </div>
    );
  }

  // ── Form ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="New Recovery Job" leading={backButton} />

      <form
        id="new-recovery-form"
        onSubmit={handleSubmit}
        className="flex-1 overflow-y-auto pb-32"
        noValidate
      >
        <div className="mx-auto max-w-lg px-4 py-5">
          <JobSection
            pairs={pairs}
            setPairs={setPairs}
            jobPic={form.jobPic}
            set={update}
            jobTypes={jobTypes}
            workshops={workshops}
          />

          <VehicleSection
            form={form}
            set={update}
            vehicleError={vehicleError}
            onVehicleNumberChange={(value) => {
              update('vehicleNumber', value);
              if (vehicleError) reset();
            }}
          />

          <CustomerSection form={form} set={update} />

          <ScheduleClaimSection claim={claim} setClaim={updateClaim} />

          {/* ── Replacement ──────────────────────────────────────────── */}
          <SectionHeader title="Replacement" />
          <YesNoRadioRow
            label="Replacement vehicle needed?"
            value={replacementToYesNo(replacement)}
            onChange={(v) => setReplacement(v ? 'NEEDED' : 'NONE')}
            required
          />

          {/* ── Assign ───────────────────────────────────────────────── */}
          <SectionHeader title="Assign" />
          <Select
            label="Assign to"
            selectSize="lg"
            options={assigneeOptions}
            value={assignee}
            onChange={(e) => setAssigneePick(e.target.value)}
          />

          {/* ── Notes ────────────────────────────────────────────────── */}
          <SectionHeader title="Notes" />
          <Textarea
            label="Remarks"
            rows={4}
            value={form.remarks}
            onChange={(e) => update('remarks', e.target.value)}
            placeholder="Optional — anything the workshop should know"
          />

          {/* Spacer so content isn't hidden under the sticky footer */}
          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────────── */}
      <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto max-w-lg">
          {submitError && <ErrorBox message={submitError} className="mb-2" />}
          {!online && (
            <p role="status" className="mb-2 text-center text-xs text-amber-700">
              You&apos;re offline — this job will be saved on this phone and created once
              you&apos;re back online.
            </p>
          )}
          <Button
            type="submit"
            form="new-recovery-form"
            size="lg"
            loading={isPending}
            disabled={!canSubmit}
            className="w-full font-semibold"
          >
            {isPending ? 'Creating…' : 'Create Recovery Job'}
          </Button>
        </div>
      </div>
    </div>
  );
}
