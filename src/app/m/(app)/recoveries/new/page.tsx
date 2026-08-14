'use client';

import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import SectionHeader from '@/components/mobile/SectionHeader';
import { YesNoRadioRow } from '@/components/mobile/breakdown/FormControls';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import RecoveryCreatedPanel from './_components/RecoveryCreatedPanel';

// ── API shapes (see the /api/mobile contract) ────────────────────────────────

/** One row of GET /api/mobile/job-types?category=RECOVERY. */
interface JobTypeOption {
  id: string;
  label: string;
}

/** One assignable SRT from GET /api/mobile/srt-roster. */
interface SrtRosterEntry {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

/** Fleet-master snapshot from GET /api/mobile/vehicle-lookup — null for an
 *  unknown plate. */
interface VehicleLookup {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
}

interface CreateRecoveryPayload {
  vehicleNumber: string;
  vehicleModel?: string;
  company?: string;
  customerName?: string;
  customerPhone?: string;
  location?: string;
  workshop?: string;
  scope: string;
  replacementDecision: ReplacementDecision;
  remarks?: string;
  assignToMobileUserId?: string;
}

interface CreateRecoveryResponse {
  jobId: string;
  caseId: string | null;
  detailId: string | null;
  replicated: boolean;
}

type ReplacementDecision = 'NEEDED' | 'NONE';

// ── Form state ───────────────────────────────────────────────────────────────

interface FormState {
  vehicleNumber: string;
  vehicleModel: string;
  company: string;
  customerName: string;
  customerPhone: string;
  location: string;
  scope: string;
  workshop: string;
  remarks: string;
}

const EMPTY_FORM: FormState = {
  vehicleNumber: '',
  vehicleModel: '',
  company: '',
  customerName: '',
  customerPhone: '',
  location: '',
  scope: '',
  workshop: '',
  remarks: '',
};

/** Trimmed value, or undefined so empty optionals drop out of the payload. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Fleet autofill — typing a plate looks it up (debounced) and fills model /
 * company / PIC contract holder. Only fields the user hasn't touched are
 * written: a field is overwritten when it is empty or still holds the
 * previous lookup's value.
 */
function useFleetAutofill(
  form: FormState,
  setForm: Dispatch<SetStateAction<FormState>>,
  online: boolean,
): void {
  const [plateQuery, setPlateQuery] = useState('');
  useEffect(() => {
    const plate = form.vehicleNumber.trim().toUpperCase();
    const timer = setTimeout(() => setPlateQuery(plate), 400);
    return () => clearTimeout(timer);
  }, [form.vehicleNumber]);

  const { data: fleet } = useQuery<VehicleLookup | null, Error>({
    queryKey: ['mobile-vehicle-lookup', plateQuery],
    queryFn: ({ signal }) =>
      mobileApi.get<VehicleLookup | null>(
        `/api/mobile/vehicle-lookup?plate=${encodeURIComponent(plateQuery)}`,
        signal,
      ),
    enabled: online && plateQuery.length >= 4,
    staleTime: 60 * 1000,
  });

  const lastAutofill = useRef({ vehicleModel: '', company: '', customerName: '' });
  // Effect event: reads the latest form without re-running the effect on every
  // keystroke, and keeps the setForm updater pure (bookkeeping happens here).
  const applyFleet = useEffectEvent((data: VehicleLookup) => {
    const auto = lastAutofill.current;
    const patch: Partial<FormState> = {};
    for (const key of ['vehicleModel', 'company', 'customerName'] as const) {
      const incoming = data[key] ?? '';
      if (form[key].trim() === '' || form[key] === auto[key]) {
        patch[key] = incoming;
        auto[key] = incoming;
      }
    }
    if (Object.keys(patch).length > 0) setForm((prev) => ({ ...prev, ...patch }));
  });

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns FormState by design and this hook only patches untouched fields from the debounced fleet lookup; splitting field ownership into the hook would fork the form state
    if (fleet) applyFleet(fleet);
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

/** Workshop dropdown options — the admin-managed GBCR partner list, with the
 *  current value kept selectable even if it has left the list. */
function useWorkshopOptions(current: string): { value: string; label: string }[] {
  const { data: workshops = [] } = useQuery<string[], Error>({
    queryKey: ['mobile-workshops'],
    queryFn: ({ signal }) => mobileApi.get<string[]>('/api/mobile/workshops', signal),
    staleTime: 5 * 60 * 1000,
  });

  return useMemo(
    () => [
      { value: '', label: '(select workshop)' },
      ...(current && !workshops.includes(current)
        ? [{ value: current, label: current }]
        : []),
      ...workshops.map((w) => ({ value: w, label: w })),
    ],
    [workshops, current],
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

/**
 * New Recovery / Breakdown job capture — mobile-web console.
 *
 * Lets an SRT raise a job from the field instead of phoning it in. Creation is
 * online-only by design: the server validates the plate against the fleet
 * master and rejects a same-day duplicate, neither of which an offline replay
 * could answer, so the submit is gated on connectivity rather than queued.
 *
 * POST /api/mobile/recoveries → 404 unknown plate, 409 open job already today.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function NewRecoveryPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();
  const scopeListId = useId();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [replacement, setReplacement] = useState<ReplacementDecision | null>(null);
  /** null = untouched, so the roster default can still apply once it loads. */
  const [assigneePick, setAssigneePick] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateRecoveryResponse | null>(null);

  function update<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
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
  const workshopOptions = useWorkshopOptions(form.workshop);

  // Fleet autofill — plate → model / company / PIC contract holder.
  useFleetAutofill(form, setForm, online);

  const { assignee, assigneeOptions } = useAssigneeOptions(roster, user?.email, assigneePick);

  // ── Submit ──────────────────────────────────────────────────────────────

  const { mutate, isPending, error, reset } = useMutation<
    CreateRecoveryResponse,
    Error,
    CreateRecoveryPayload
  >({
    mutationFn: (payload) =>
      mobileApi.post<CreateRecoveryResponse>('/api/mobile/recoveries', payload),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
      setCreated(result);
    },
  });

  const canSubmit =
    Boolean(form.vehicleNumber.trim()) &&
    Boolean(form.scope.trim()) &&
    replacement !== null &&
    online &&
    !isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || replacement === null) return;

    mutate({
      vehicleNumber: form.vehicleNumber.trim(),
      scope: form.scope.trim(),
      replacementDecision: replacement,
      ...(optional(form.vehicleModel) ? { vehicleModel: optional(form.vehicleModel) } : {}),
      ...(optional(form.company) ? { company: optional(form.company) } : {}),
      ...(optional(form.customerName) ? { customerName: optional(form.customerName) } : {}),
      ...(optional(form.customerPhone) ? { customerPhone: optional(form.customerPhone) } : {}),
      ...(optional(form.location) ? { location: optional(form.location) } : {}),
      ...(optional(form.workshop) ? { workshop: optional(form.workshop) } : {}),
      ...(optional(form.remarks) ? { remarks: optional(form.remarks) } : {}),
      ...(assignee ? { assignToMobileUserId: assignee } : {}),
    });
  }

  // A rejected plate belongs beside the plate field; everything else (duplicate
  // job, auth, server) surfaces next to the submit button.
  const apiError = error instanceof MobileApiError ? error : null;
  const vehicleError = apiError?.status === 404 ? apiError.message : '';
  const submitError = error && apiError?.status !== 404
    ? (apiError?.message ?? 'Could not create the job. Please try again.')
    : '';

  const backButton = <MobileBackButton onClick={() => router.back()} label="Go back" />;

  // ── Created ─────────────────────────────────────────────────────────────

  if (created) {
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader title="Recovery Job Created" leading={backButton} />
        <RecoveryCreatedPanel
          reference={created.detailId ?? created.jobId}
          replicated={created.replicated}
          onView={() =>
            router.push(created.caseId ? `/m/recoveries/${created.caseId}` : '/m/recoveries')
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
          {/* ── Vehicle ──────────────────────────────────────────────── */}
          <SectionHeader title="Vehicle" />
          <div className="flex flex-col gap-3">
            <Input
              label="Vehicle Number"
              inputSize="lg"
              value={form.vehicleNumber}
              onChange={(e) => {
                update('vehicleNumber', e.target.value.toUpperCase());
                if (vehicleError) reset();
              }}
              placeholder="e.g. GBC1234X"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              required
            />
            {vehicleError && <ErrorBox message={vehicleError} />}
            <Input
              label="Vehicle Model"
              inputSize="lg"
              value={form.vehicleModel}
              onChange={(e) => update('vehicleModel', e.target.value)}
              placeholder="Optional"
            />
          </div>

          {/* ── Customer ─────────────────────────────────────────────── */}
          <SectionHeader title="Customer" />
          <div className="flex flex-col gap-3">
            <Input
              label="Company"
              inputSize="lg"
              value={form.company}
              onChange={(e) => update('company', e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Customer Name"
              inputSize="lg"
              value={form.customerName}
              onChange={(e) => update('customerName', e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Customer Phone"
              inputSize="lg"
              type="tel"
              inputMode="tel"
              value={form.customerPhone}
              onChange={(e) => update('customerPhone', e.target.value)}
              placeholder="Optional"
            />
            <Textarea
              label="Location / Address"
              rows={3}
              value={form.location}
              onChange={(e) => update('location', e.target.value)}
              placeholder="Where is the vehicle?"
            />
          </div>

          {/* ── Job ──────────────────────────────────────────────────── */}
          <SectionHeader title="Job" />
          <div className="flex flex-col gap-3">
            <Input
              label="Job Type / Scope"
              inputSize="lg"
              value={form.scope}
              onChange={(e) => update('scope', e.target.value)}
              placeholder="e.g. Tow to workshop"
              list={scopeListId}
              autoComplete="off"
              required
            />
            <datalist id={scopeListId}>
              {jobTypes.map((t) => (
                <option key={t.id} value={t.label} />
              ))}
            </datalist>
            <Select
              label="Workshop"
              selectSize="lg"
              options={workshopOptions}
              value={form.workshop}
              onChange={(e) => update('workshop', e.target.value)}
            />
          </div>

          {/* ── Replacement ──────────────────────────────────────────── */}
          <SectionHeader title="Replacement" />
          <YesNoRadioRow
            label="Replacement vehicle needed?"
            value={replacement === null ? null : replacement === 'NEEDED'}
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
              You&apos;re offline — job creation needs a live connection to check the plate.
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

// ── Helpers ──────────────────────────────────────────────────────────────────

function ErrorBox({ message, className }: { message: string; className?: string }) {
  return (
    <p
      role="alert"
      className={`rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700${
        className ? ` ${className}` : ''
      }`}
    >
      {message}
    </p>
  );
}
