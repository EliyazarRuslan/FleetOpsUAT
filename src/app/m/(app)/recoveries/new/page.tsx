'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { recoveryDetailRoute } from '@/lib/mobile/routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import SectionJumpList from '@/components/mobile/kit/SectionJumpList';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { mobileApi } from '@/lib/mobile/client';
import { useWorkshopList } from '@/lib/mobile/useWorkshopList';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { submitOrQueue, type SubmitOutcome } from '@/lib/offline/submitOrQueue';
import { clearStableClientId, CLAIM_CLIENT_ID_TTL_MS } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import RecoveryCreatedPanel from './_components/RecoveryCreatedPanel';
import CustomerSection from './_components/CustomerSection';
import SituationSection from './_components/SituationSection';
import ScheduleClaimSection from './_components/ScheduleClaimSection';
import VehicleSection from './_components/VehicleSection';
import { CreateActionBar, NewRecoverySection } from './_components/NewRecoveryChrome';
import { useFleetPlates } from './_components/useFleetPlates';
import { useFleetAutofill, useReplacementModelAutofill } from './_lib/useFleetAutofill';
import WorkshopInfoCard from '@/components/mobile/WorkshopInfoCard';
import { useOnline } from '@/lib/mobile/useOnline';
import { useAssigneeOptions } from './_lib/useAssigneeOptions';
import { EMPTY_CLAIM, buildCreatePayload } from './_lib/createPayload';
import {
  NEW_RECOVERY_ORDER,
  NEW_RECOVERY_TITLE,
  deriveNewRecoverySections,
  newRecoveryDomId,
} from './_lib/newRecoverySections';
import { overtimePairIncomplete } from '@/lib/overtime';
import { deriveTripAllowance } from '@/app/m/(app)/assignments/detailing/_components/tripAllowance';
import {
  canSubmitRecovery,
  cleanScopePairs,
  createBlockedReason,
  offlinePlateError,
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
} from './_components/types';

// ── Page ─────────────────────────────────────────────────────────────────────

/**
 * New Recovery / Breakdown job capture — mobile-web console.
 *
 * Lets an SRT raise a job from the field instead of phoning it in. Vehicle
 * and situation (scope, location, replacement) come first — what dispatch
 * needs — then customer details; the optional schedule / claim / overtime
 * extras stay closed until opened. Create names what is still missing.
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

  // Fleet autofill — plate → model / company / PIC holder / OBU / fuel, plus
  // the read-only Workshop information card (the Workshop box is left for the
  // SRT to pick from the nature of the breakdown); replacement plate → its
  // model.
  const fleet = useFleetAutofill(form, setForm, online, lookupFleetPlate);
  useReplacementModelAutofill(form, setForm, online, lookupFleetPlate);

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

  const gate = {
    vehicleNumber: form.vehicleNumber,
    joinedScope,
    replacement,
    otIncomplete,
    plateBlocked,
    isPending,
  };
  const canSubmit = canSubmitRecovery(gate);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || replacement === null) return;
    mutate(buildCreatePayload({ form, joinedScope, cleanPairs, claim, replacement, assignee }));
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

  const sections = deriveNewRecoverySections({
    form,
    joinedScope,
    replacement,
    claim,
    otIncomplete,
    vehicleError,
    assigneeLabel: assigneeOptions.find((o) => o.value === assignee)?.label ?? '',
  });
  const jumpTargets = NEW_RECOVERY_ORDER.map((id) => ({
    id: newRecoveryDomId(id),
    title: NEW_RECOVERY_TITLE[id],
    status: sections[id].status,
  }));

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="New Recovery Job" leading={backButton} />

      <form
        id="new-recovery-form"
        onSubmit={handleSubmit}
        className="flex-1 overflow-y-auto pb-32"
        noValidate
      >
        {/* Vehicle and situation first (what dispatch needs), then details;
            optional extras stay closed until opened. */}
        <div className="mx-auto flex max-w-lg md:max-w-none flex-col gap-3 px-4 py-4">
          <SectionJumpList sections={jumpTargets} />

          <NewRecoverySection id="vehicle" view={sections.vehicle}>
            <VehicleSection
              form={form}
              set={update}
              vehicleError={vehicleError}
              onVehicleNumberChange={(value) => {
                update('vehicleNumber', value);
                if (vehicleError) reset();
              }}
            />
            <div className="mt-4">
              <WorkshopInfoCard info={fleet?.info} plateFound={Boolean(fleet)} online={online} />
            </div>
          </NewRecoverySection>

          <NewRecoverySection id="situation" view={sections.situation}>
            <SituationSection
              pairs={pairs}
              setPairs={setPairs}
              location={form.location}
              set={update}
              replacement={replacement}
              onReplacement={setReplacement}
              jobTypes={jobTypes}
              workshops={workshops}
            />
          </NewRecoverySection>

          <NewRecoverySection id="customer" view={sections.customer}>
            <CustomerSection form={form} set={update} />
          </NewRecoverySection>

          <NewRecoverySection id="extras" view={sections.extras}>
            <ScheduleClaimSection claim={claim} setClaim={updateClaim} />
          </NewRecoverySection>

          <NewRecoverySection id="assign" view={sections.assign}>
            <Select
              label="Assign to"
              selectSize="lg"
              options={assigneeOptions}
              value={assignee}
              onChange={(e) => setAssigneePick(e.target.value)}
            />
          </NewRecoverySection>

          <NewRecoverySection id="notes" view={sections.notes}>
            <Textarea
              label="Remarks"
              rows={4}
              value={form.remarks}
              onChange={(e) => update('remarks', e.target.value)}
              placeholder="Optional — anything the workshop should know"
            />
          </NewRecoverySection>
        </div>
      </form>

      <CreateActionBar
        online={online}
        isPending={isPending}
        blockedReason={createBlockedReason(gate, offlinePlateMessage)}
        submitError={submitError}
        onCreate={handleSubmit}
      />
    </div>
  );
}
