'use client';

import Image from 'next/image';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import PhotoCapture from '@/components/inspection/PhotoCapture';
import SignatureCanvas from '@/components/inspection/SignatureCanvas';
import StarRating from '@/components/inspection/StarRating';
import VehicleDiagram from '@/components/inspection/VehicleDiagram';
import MobileInspectionForm from '@/components/inspection/MobileInspectionForm';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { formatDate } from '@/lib/utils';
import { statusLabel, statusTone, typeLabel, typeTone } from '../_lib/badges';

// --- Types ---

interface InspectionPhoto {
  id: number;
  photo_type: string;
  file_path: string;
}

interface InspectionDamage {
  id: number;
  diagram_view: string;
  diagram_x: number;
  diagram_y: number;
  damage_type: string;
  severity: string;
  description: string;
  is_pre_existing: boolean;
}

interface InspectionData {
  id: number;
  vehicle_assetnum: string;
  vehicle_regno: string;
  inspection_type: string;
  status: string;
  inspector_name: string;
  inspection_date: string;
  booking_id: number | null;
  // Checklist
  exterior_condition: string | null;
  interior_condition: string | null;
  functionality_check: string | null;
  tire_condition: string | null;
  safety_equipment: string | null;
  cleanliness_interior: number | null;
  cleanliness_exterior: number | null;
  smell_condition: string | null;
  fuel_level: string | null;
  mileage_reading: number | null;
  overall_notes: string | null;
  // Signatures
  inspector_signature: string | null;
  customer_signature: string | null;
  customer_acknowledged: boolean;
  // Related
  damages: InspectionDamage[];
  photos: InspectionPhoto[];
}

// --- Constants ---

const PHOTO_SLOTS = [
  { type: 'front', label: 'Front' },
  { type: 'rear', label: 'Rear' },
  { type: 'left', label: 'Left' },
  { type: 'right', label: 'Right' },
  { type: 'front_left', label: 'Front-Left' },
  { type: 'front_right', label: 'Front-Right' },
  { type: 'rear_left', label: 'Rear-Left' },
  { type: 'rear_right', label: 'Rear-Right' },
  { type: 'interior_front', label: 'Interior Front' },
  { type: 'interior_rear', label: 'Interior Rear' },
  { type: 'dashboard_odometer', label: 'Dashboard/Odometer' },
  { type: 'fuel_gauge', label: 'Fuel Gauge' },
];

const damageTypeOptions = [
  { label: 'Scratch', value: 'scratch' },
  { label: 'Dent', value: 'dent' },
  { label: 'Crack', value: 'crack' },
  { label: 'Chip', value: 'chip' },
  { label: 'Stain', value: 'stain' },
  { label: 'Tear', value: 'tear' },
  { label: 'Missing Part', value: 'missing_part' },
  { label: 'Other', value: 'other' },
];

const severityOptions = [
  { label: 'Minor', value: 'minor' },
  { label: 'Moderate', value: 'moderate' },
  { label: 'Severe', value: 'severe' },
];

const smellOptions = [
  { label: 'None', value: 'none' },
  { label: 'Smoke', value: 'smoke' },
  { label: 'Food', value: 'food' },
  { label: 'Other', value: 'other' },
];

const fuelLevelOptions = [
  { label: 'Empty', value: 'empty' },
  { label: 'Quarter', value: 'quarter' },
  { label: 'Half', value: 'half' },
  { label: 'Three Quarter', value: 'three_quarter' },
  { label: 'Full', value: 'full' },
];

// --- Page Component ---

// react-doctor-disable-next-line react-doctor/no-giant-component -- detail page coordinates 4+ sections (header, photos, damages, signoff) sharing inspection data; sub-sections already extracted (DamagesSection)
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed load/data/UI state; load state machine + UI toggles are independent concerns
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function InspectionDetailPage() {
  const params = useParams();
  const id = Number(params.id);

  // Explicit load state machine. Prevents spinner-forever bugs by
  // distinguishing error, 404, timeout, and success from the initial
  // loading state. Never overlap spinner with a terminal state.
  type LoadStatus = 'loading' | 'success' | 'error' | 'notFound' | 'timeout';
  // TODO: refactor to useReducer (6 useState — mixed load/section/submit concerns)
  const [data, setData] = useState<InspectionData | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] = useState('photos');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Debounce timer + pending updates buffer. Without buffering, rapid
  // field clicks would overwrite each other because each autoSave call
  // clears the previous timer with a new single-field payload.
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingUpdatesRef = useRef<Partial<InspectionData>>({});

  // Track the in-flight fetch so Retry can cancel a stuck request
  // and the soft-timeout handler can surface a timeout UI without
  // leaving the underlying fetch dangling.
  const abortRef = useRef<AbortController | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const fetchData = useCallback(async () => {
    // Cancel any previous attempt before starting a new one.
    if (abortRef.current) abortRef.current.abort();
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    const controller = new AbortController();
    abortRef.current = controller;

    setStatus('loading');
    setError('');

    // Soft 10s timeout: if the fetch hasn't resolved, show the
    // timeout UI and abort the network request so the browser
    // stops waiting on an unresponsive endpoint.
    timeoutRef.current = setTimeout(() => {
      controller.abort();
      setStatus('timeout');
    }, 10_000);

    if (!Number.isFinite(id) || id <= 0) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setStatus('notFound');
      return;
    }

    try {
      const res = await fetch(`/api/inspections/${id}`, { signal: controller.signal });
      if (timeoutRef.current) clearTimeout(timeoutRef.current);

      if (res.status === 404) {
        setStatus('notFound');
        return;
      }
      if (!res.ok) {
        setError(`Request failed (${res.status})`);
        setStatus('error');
        return;
      }
      const json = await res.json();
      if (!json?.success) {
        setError(json?.error || 'Failed to load inspection');
        setStatus('error');
        return;
      }
      if (!json.data) {
        setStatus('notFound');
        return;
      }
      setData(json.data);
      setStatus('success');
    } catch (err: unknown) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      // AbortError is expected when the soft-timeout fires or when
      // a new fetch supersedes this one — don't clobber that state.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Network error');
      setStatus('error');
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    fetchData();
    return () => {
      // react-doctor-disable-next-line react-doctor/exhaustive-deps -- ref read in cleanup is intentional: Retry reassigns abortRef.current to a newer controller, and unmount must abort whichever fetch is in-flight at that moment, not the one captured at mount
      if (abortRef.current) abortRef.current.abort();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [fetchData]);

  // Auto-save checklist fields (debounced). Accumulate all pending
  // updates in a ref so rapid field changes flush together instead of
  // clobbering each other when the debounce timer resets.
  const autoSave = useCallback(
    (updates: Partial<InspectionData>) => {
      pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        const payload = pendingUpdatesRef.current;
        pendingUpdatesRef.current = {};
        if (Object.keys(payload).length === 0) return;
        try {
          await fetch(`/api/inspections/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
        } catch {
          // Silently fail - data persists locally
        }
      }, 800);
    },
    [id]
  );

  // Functional setter avoids stale-closure bugs when users click rapidly
  // (e.g. toggling multiple checklist items before React re-renders).
  const updateField = useCallback(
    <K extends keyof InspectionData>(field: K, value: InspectionData[K]) => {
      setData((prev) => (prev ? { ...prev, [field]: value } : prev));
      autoSave({ [field]: value });
    },
    [autoSave],
  );

  // --- Submit ---
  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch(`/api/inspections/${id}/submit`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setSubmitError((j as { error?: string }).error || 'Submission failed');
        return;
      }
      const json = await res.json();
      if (json.success) {
        await fetchData();
      } else {
        setSubmitError(json.error || 'Submission failed');
      }
    } catch {
      setSubmitError('Network error');
    } finally {
      setSubmitting(false);
    }
  };

  // --- Loading / Error / 404 / Timeout / Empty states ---
  // Render terminal-ish states as centered cards with icon + description +
  // action so the user always has a clear next step — never a bare spinner.
  if (status === 'loading') {
    return (
      <output
        className="card mx-auto flex max-w-md flex-col items-center justify-center gap-3 px-6 py-10 text-center"
        aria-label="Loading inspection"
      >
        <div className="flex size-12 items-center justify-center rounded-full bg-neutral-100">
          <Spinner size="md" />
        </div>
        <div>
          <p className="text-base font-semibold text-charcoal">Loading inspection…</p>
          <p className="mt-1 text-sm text-neutral-500">Fetching photos, checks, and signatures.</p>
        </div>
      </output>
    );
  }

  if (status === 'timeout') {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          tone="error"
          title="This is taking longer than expected"
          description="The server didn't respond in time. Check your connection and try again."
          action={
            <div className="flex flex-wrap gap-2 justify-center">
              <Link href="/inspections">
                <Button variant="ghost" size="sm">Back to Inspections</Button>
              </Link>
              <Button size="sm" onClick={() => fetchData()}>Retry</Button>
            </div>
          }
        />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          tone="error"
          title="Failed to load inspection"
          description={error || 'Something went wrong while loading this inspection.'}
          action={
            <div className="flex flex-wrap gap-2 justify-center">
              <Link href="/inspections">
                <Button variant="ghost" size="sm">Back to Inspections</Button>
              </Link>
              <Button size="sm" onClick={() => fetchData()}>Retry</Button>
            </div>
          }
        />
      </div>
    );
  }

  if (status === 'notFound' || !data) {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          title="Inspection not found"
          description="This inspection may have been deleted or the link is invalid."
          action={
            <Link href="/inspections">
              <Button size="sm">Back to Inspections</Button>
            </Link>
          }
        />
      </div>
    );
  }

  // Data loaded but contains no meaningful fields — surface a placeholder
  // instead of rendering an empty inspection shell.
  const hasAnyFieldValue =
    data.photos.length > 0 ||
    data.damages.length > 0 ||
    !!data.exterior_condition ||
    !!data.interior_condition ||
    !!data.functionality_check ||
    !!data.tire_condition ||
    !!data.safety_equipment ||
    data.cleanliness_interior != null ||
    data.cleanliness_exterior != null ||
    !!data.smell_condition ||
    !!data.fuel_level ||
    data.mileage_reading != null ||
    !!data.overall_notes ||
    !!data.inspector_signature ||
    !!data.customer_signature;

  const isEmptyInspection =
    !data.vehicle_assetnum && !data.vehicle_regno && !data.inspection_type && !hasAnyFieldValue;

  if (isEmptyInspection) {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          title="No inspection data yet"
          description="This inspection record has no fields filled in."
          action={
            <Link href="/inspections">
              <Button size="sm">Back to Inspections</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const sections = [
    { id: 'photos', label: 'Photos', count: data.photos.length },
    { id: 'checklist', label: 'Checklist' },
    { id: 'damages', label: 'Damages', count: data.damages.length },
    { id: 'signatures', label: 'Notes & Signatures' },
    { id: 'submit', label: 'Submit' },
  ];

  const isEditable = ['draft', 'in_progress'].includes(data.status);

  return (
    <div className="space-y-4 animate-fade-in max-w-5xl mx-auto">
      {/* Header — stack vertically on mobile so the primary action is always
          reachable without horizontal scroll. Text wraps via flex-wrap and
          min-w-0 to prevent overflow on small screens. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <Link
            href="/inspections"
            className="inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-primary transition-colors"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Back to Inspections
          </Link>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-semibold text-neutral-900">
              Inspection #{data.id}
            </h1>
            <StatusBadge tone={typeTone(data.inspection_type)} size="sm">
              {typeLabel(data.inspection_type)}
            </StatusBadge>
            <StatusBadge tone={statusTone(data.status)} size="sm">
              {statusLabel(data.status)}
            </StatusBadge>
          </div>
          <p className="text-sm font-medium text-neutral-500 break-words">
            Vehicle: <span className="font-semibold text-neutral-700">{data.vehicle_assetnum}</span>
            {data.vehicle_regno && (
              <> &middot; <span className="font-semibold text-neutral-700">{data.vehicle_regno}</span></>
            )}
            {data.inspection_date && (
              <> &middot; {formatDate(data.inspection_date)}</>
            )}
          </p>
        </div>
        {isEditable && data.status === 'in_progress' && (
          <Button
            onClick={handleSubmit}
            loading={submitting}
            className="w-full sm:w-auto shrink-0"
          >
            Submit Inspection
          </Button>
        )}
      </div>

      {/* Desktop: Section Tabs */}
      <div className="hidden md:flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setActiveSection(s.id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-bold whitespace-nowrap transition-colors touch-manipulation ${
              activeSection === s.id
                ? 'bg-primary text-charcoal'
                : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
            }`}
          >
            {s.label}
            {s.count !== undefined && (
              <span
                className={`inline-flex items-center justify-center size-5 rounded-full text-xs ${
                  activeSection === s.id ? 'bg-white/20 text-white' : 'bg-neutral-200 text-neutral-600'
                }`}
              >
                {s.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Desktop: Section Content */}
      <div className="hidden md:block">
        {activeSection === 'photos' && (
          <PhotosSection data={data} isEditable={isEditable} onRefresh={fetchData} />
        )}
        {activeSection === 'checklist' && (
          <ChecklistSection data={data} isEditable={isEditable} updateField={updateField} />
        )}
        {activeSection === 'damages' && (
          <DamagesSection data={data} isEditable={isEditable} inspectionId={id} onRefresh={fetchData} />
        )}
        {activeSection === 'signatures' && (
          <SignaturesSection data={data} isEditable={isEditable} updateField={updateField} inspectionId={id} onRefresh={fetchData} />
        )}
        {activeSection === 'submit' && (
          <SubmitSection
            data={data}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitError={submitError}
            isEditable={isEditable}
          />
        )}
      </div>

      {/* Mobile: Multi-step wizard */}
      <div className="md:hidden">
        <MobileInspectionForm>
          <PhotosSection data={data} isEditable={isEditable} onRefresh={fetchData} />
          <ChecklistSection data={data} isEditable={isEditable} updateField={updateField} />
          <DamagesSection data={data} isEditable={isEditable} inspectionId={id} onRefresh={fetchData} />
          <SignaturesSection data={data} isEditable={isEditable} updateField={updateField} inspectionId={id} onRefresh={fetchData} />
          <SubmitSection
            data={data}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitError={submitError}
            isEditable={isEditable}
          />
        </MobileInspectionForm>
      </div>
    </div>
  );
}

// --- Section: Photos ---

function PhotosSection({
  data,
  isEditable,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  onRefresh: () => void;
}) {
  const photoMap = new Map(data.photos.map((p) => [p.photo_type, { url: `/api/files/${p.file_path}`, id: p.id }]));

  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-charcoal">Vehicle Photos</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          {data.photos.length} of {PHOTO_SLOTS.length} photos captured
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {PHOTO_SLOTS.map((slot) => {
          const photo = photoMap.get(slot.type);
          return (
            <PhotoCapture
              key={slot.type}
              photoType={slot.type}
              label={slot.label}
              existingUrl={photo?.url}
              existingPhotoId={photo?.id}
              inspectionId={data.id}
              onUploaded={onRefresh}
              editable={isEditable}
            />
          );
        })}
      </div>
    </section>
  );
}

// --- Section: Checklist ---

function PassFailToggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string | null;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-neutral-100 last:border-0">
      <span className="text-sm font-semibold text-neutral-700">{label}</span>
      <div className="flex gap-2" role="group" aria-label={`${label} pass or fail`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('pass')}
          aria-pressed={value === 'pass'}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg font-bold transition-colors touch-manipulation border ${
            value === 'pass'
              ? 'bg-green-100 text-green-800 border-green-400 ring-2 ring-green-300'
              : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:bg-neutral-200'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          PASS
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('fail')}
          aria-pressed={value === 'fail'}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg font-bold transition-colors touch-manipulation border ${
            value === 'fail'
              ? 'bg-red-100 text-red-800 border-red-400 ring-2 ring-red-300'
              : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:bg-neutral-200'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          FAIL
        </button>
      </div>
    </div>
  );
}

function ChecklistSection({
  data,
  isEditable,
  updateField,
}: {
  data: InspectionData;
  isEditable: boolean;
  updateField: <K extends keyof InspectionData>(field: K, value: InspectionData[K]) => void;
}) {
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Condition Checks</h2>
        <div className="divide-y divide-neutral-100">
          <PassFailToggle
            label="Exterior Condition"
            value={data.exterior_condition}
            onChange={(v) => updateField('exterior_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Interior Condition"
            value={data.interior_condition}
            onChange={(v) => updateField('interior_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Functionality Check"
            value={data.functionality_check}
            onChange={(v) => updateField('functionality_check', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Tire Condition"
            value={data.tire_condition}
            onChange={(v) => updateField('tire_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Safety Equipment"
            value={data.safety_equipment}
            onChange={(v) => updateField('safety_equipment', v)}
            disabled={!isEditable}
          />
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Cleanliness &amp; Other</h2>
        <div className="space-y-5">
          <StarRating
            label="Cleanliness Interior"
            value={data.cleanliness_interior || 0}
            onChange={(v) => updateField('cleanliness_interior', v)}
            disabled={!isEditable}
          />
          <StarRating
            label="Cleanliness Exterior"
            value={data.cleanliness_exterior || 0}
            onChange={(v) => updateField('cleanliness_exterior', v)}
            disabled={!isEditable}
          />
          <Select
            label="Smell"
            value={data.smell_condition || 'none'}
            onChange={(e) => updateField('smell_condition', e.target.value)}
            options={smellOptions}
            disabled={!isEditable}
          />
          <Select
            label="Fuel Level"
            value={data.fuel_level || ''}
            onChange={(e) => updateField('fuel_level', e.target.value)}
            options={fuelLevelOptions}
            placeholder="Select fuel level"
            disabled={!isEditable}
          />
          <Input
            label="Mileage Reading"
            type="number"
            value={data.mileage_reading ?? ''}
            onChange={(e) =>
              updateField('mileage_reading', e.target.value ? Number(e.target.value) : null)
            }
            placeholder="Enter odometer reading"
            disabled={!isEditable}
          />
        </div>
      </section>
    </div>
  );
}

// --- Section: Damages ---

const SEVERITY_COLOR: Record<string, string> = {
  minor: 'bg-yellow-100 text-yellow-800',
  moderate: 'bg-orange-100 text-orange-800',
  severe: 'bg-red-100 text-red-800',
};

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- damages section has independent UI states (active view, form open, save/delete progress); each owns its own update path
function DamagesSection({
  data,
  isEditable,
  inspectionId,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  inspectionId: number;
  onRefresh: () => void;
}) {
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- DamagesSection has independent view/form/save/delete slices; reducer would not improve cohesion
  const [activeView, setActiveView] = useState<'top' | 'front' | 'rear' | 'left' | 'right'>('top');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [form, setForm] = useState({
    diagram_view: 'top' as string,
    diagram_x: 0.5,
    diagram_y: 0.5,
    damage_type: 'scratch',
    severity: 'minor',
    description: '',
    is_pre_existing: false,
  });

  const handleDiagramTap = (view: string, x: number, y: number) => {
    if (!isEditable) return;
    setForm(prev => ({ ...prev, diagram_view: view, diagram_x: x, diagram_y: y }));
    setShowForm(true);
  };

  const handleSaveDamage = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/inspections/${inspectionId}/damages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setShowForm(false);
        setForm({ diagram_view: activeView, diagram_x: 0.5, diagram_y: 0.5, damage_type: 'scratch', severity: 'minor', description: '', is_pre_existing: false });
        onRefresh();
      }
    } catch {
      // silently fail
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (confirmDeleteId == null) return;
    const damageId = confirmDeleteId;
    setConfirmDeleteId(null);
    setDeleting(damageId);
    try {
      const res = await fetch(`/api/inspections/${inspectionId}/damages/${damageId}`, { method: 'DELETE' });
      if (res.ok) onRefresh();
    } catch { /* silently fail */ }
    finally { setDeleting(null); }
  };

  // Map damages to VehicleDiagram format
  const diagramDamages = data.damages.map(d => ({
    id: d.id,
    diagram_view: (d.diagram_view || 'top') as 'top' | 'front' | 'rear' | 'left' | 'right',
    diagram_x: d.diagram_x,
    diagram_y: d.diagram_y,
    damage_type: d.damage_type,
    severity: d.severity,
    description: d.description,
    is_pre_existing: !!d.is_pre_existing,
  }));

  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-charcoal">Vehicle Damage</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          {data.damages.length} damage{data.damages.length !== 1 ? 's' : ''} recorded
        </p>
      </div>
      <div className="space-y-4">
        {/* Interactive Vehicle Diagram */}
        <VehicleDiagram
          damages={diagramDamages}
          onAddDamage={handleDiagramTap}
          onSelectDamage={(d) => { if (d.id) { /* scroll to damage in list */ } }}
          activeView={activeView}
          onViewChange={setActiveView}
        />

        {/* Damage Form (shown after tapping on diagram) */}
        {showForm && isEditable && (
          <div className="p-4 bg-amber-50 rounded-lg border border-amber-200 space-y-4 animate-fade-in">
            <p className="text-sm font-semibold text-amber-800">
              Mark damage at position ({form.diagram_x.toFixed(2)}, {form.diagram_y.toFixed(2)}) on {form.diagram_view} view
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Damage Type"
                value={form.damage_type}
                onChange={(e) => setForm(prev => ({ ...prev, damage_type: e.target.value }))}
                options={damageTypeOptions}
              />
              <Select
                label="Severity"
                value={form.severity}
                onChange={(e) => setForm(prev => ({ ...prev, severity: e.target.value }))}
                options={severityOptions}
              />
            </div>
            <Textarea
              label="Description"
              value={form.description}
              onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
              placeholder="Describe the damage..."
              rows={2}
            />
            <label className="flex items-center gap-2 cursor-pointer touch-manipulation">
              <input
                type="checkbox"
                checked={form.is_pre_existing}
                onChange={(e) => setForm(prev => ({ ...prev, is_pre_existing: e.target.checked }))}
                className="size-5 rounded border-neutral-300 text-primary focus:ring-primary"
              />
              <span className="text-sm font-medium text-neutral-700">Pre-existing damage</span>
            </label>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button onClick={handleSaveDamage} loading={saving} size="sm">Save Damage</Button>
            </div>
          </div>
        )}

        {/* Damage List */}
        {data.damages.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-neutral-700">Recorded Damages</h4>
            {data.damages.map((d, i) => (
              <div key={d.id} className="flex items-start justify-between p-3 bg-white border border-neutral-200 rounded-xl">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="size-6 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold shrink-0">{i + 1}</span>
                    <span className="text-sm font-semibold text-neutral-900 capitalize">{d.damage_type.replace('_', ' ')}</span>
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${SEVERITY_COLOR[d.severity] || 'bg-neutral-100 text-neutral-700'}`}>{d.severity}</span>
                    <span className="text-xs font-medium text-neutral-400 capitalize">{d.diagram_view} view</span>
                    {d.is_pre_existing && <StatusBadge tone="warning" size="sm">Pre-existing</StatusBadge>}
                  </div>
                  {d.description && <p className="text-sm font-medium text-neutral-600 ml-8 break-words">{d.description}</p>}
                </div>
                {isEditable && (
                  <button type="button" onClick={() => setConfirmDeleteId(d.id)} disabled={deleting === d.id}
                    className="ml-3 p-2 text-neutral-400 hover:text-red-600 transition-colors touch-manipulation shrink-0">
                    {deleting === d.id ? <Spinner size="sm" /> : (
                      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmDeleteId != null}
        onClose={() => setConfirmDeleteId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete this damage record?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />
    </section>
  );
}

// --- Section: Notes & Signatures ---

function SignaturesSection({
  data,
  isEditable,
  updateField,
  inspectionId,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  updateField: <K extends keyof InspectionData>(field: K, value: InspectionData[K]) => void;
  inspectionId: number;
  onRefresh: () => void;
}) {
  const saveSignature = async (field: 'inspector_signature' | 'customer_signature', dataUrl: string) => {
    try {
      const type = field === 'inspector_signature' ? 'inspector' : 'customer';
      await fetch(`/api/inspections/${inspectionId}/signature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, signature: dataUrl }),
      });
      onRefresh();
    } catch {
      // silently fail
    }
  };

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Overall Notes</h2>
        <Textarea
          value={data.overall_notes || ''}
          onChange={(e) => updateField('overall_notes', e.target.value)}
          placeholder="Add any overall notes about the inspection..."
          rows={4}
          disabled={!isEditable}
        />
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Inspector Signature</h2>
        <SignatureCanvas
          onSave={(url) => saveSignature('inspector_signature', url)}
          existingSignature={data.inspector_signature ? `/api/files/${data.inspector_signature}` : undefined}
          disabled={!isEditable}
        />
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Customer Signature</h2>
        {data.customer_acknowledged && data.customer_signature ? (
          <div className="space-y-2">
            <div className="border border-neutral-200 rounded-lg p-4 bg-neutral-50">
              <Image src={`/api/files/${data.customer_signature}`} alt="Customer signature" width={320} height={128} unoptimized className="max-h-32 mx-auto w-auto h-auto" />
            </div>
            <StatusBadge tone="success" size="sm">Customer Acknowledged</StatusBadge>
          </div>
        ) : (
          <SignatureCanvas
            onSave={(url) => saveSignature('customer_signature', url)}
            existingSignature={data.customer_signature ? `/api/files/${data.customer_signature}` : undefined}
            disabled={!isEditable}
          />
        )}
      </section>
    </div>
  );
}

// --- Section: Submit ---

function SubmitSection({
  data,
  onSubmit,
  submitting,
  submitError,
  isEditable,
}: {
  data: InspectionData;
  onSubmit: () => void;
  submitting: boolean;
  submitError: string;
  isEditable: boolean;
}) {
  const photoCount = data.photos.length;
  const checklistFields = [
    data.exterior_condition,
    data.interior_condition,
    data.functionality_check,
    data.tire_condition,
    data.safety_equipment,
  ];
  const checklistFilled = checklistFields.filter(Boolean).length;
  const hasMileage = data.mileage_reading != null;
  const hasFuel = !!data.fuel_level;
  const hasInspectorSig = !!data.inspector_signature;

  const canSubmit = hasMileage;

  const completionItems = [
    { label: 'Mileage reading', value: hasMileage ? 'Recorded' : 'Required', ok: hasMileage, required: true },
    { label: 'Photos captured', value: `${photoCount}/${PHOTO_SLOTS.length}`, ok: photoCount > 0, required: false },
    { label: 'Checklist items', value: `${checklistFilled}/5`, ok: checklistFilled > 0, required: false },
    { label: 'Fuel level', value: hasFuel ? 'Recorded' : 'Optional', ok: hasFuel, required: false },
    { label: 'Inspector signature', value: hasInspectorSig ? 'Signed' : 'Optional', ok: hasInspectorSig, required: false },
    { label: 'Damages recorded', value: String(data.damages.length), ok: true, required: false },
  ];

  if (!isEditable) {
    return (
      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-charcoal">Inspection Submitted</h2>
        <p className="text-sm font-medium text-neutral-500">
          This inspection has been submitted and is no longer editable.
          Current status:{' '}
          <StatusBadge tone={statusTone(data.status)} size="sm">
            {statusLabel(data.status)}
          </StatusBadge>
        </p>
      </section>
    );
  }

  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-charcoal">Submit Inspection</h2>
        <p className="mt-0.5 text-xs text-neutral-500">Review completion status before submitting</p>
      </div>
      <div className="space-y-4">
        <div className="space-y-2">
          {completionItems.map((item) => (
            <div key={item.label} className="flex items-center justify-between py-2 border-b border-neutral-100 last:border-0">
              <span className="text-sm font-medium text-neutral-700">{item.label}</span>
              <div className="flex items-center gap-2">
                <span className={`text-sm font-semibold ${item.ok ? 'text-green-700' : 'text-amber-600'}`}>
                  {item.value}
                </span>
                {item.ok ? (
                  <svg className="size-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <svg className="size-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.268 16.5c-.77.833.192 2.5 1.732 2.5z" />
                  </svg>
                )}
              </div>
            </div>
          ))}
        </div>

        {!canSubmit && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm font-medium text-amber-700">
            Please record the mileage reading before submitting.
          </div>
        )}

        {submitError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm font-medium text-red-700">
            {submitError}
          </div>
        )}

        <Button onClick={onSubmit} loading={submitting} disabled={!canSubmit} size="lg" className="w-full">
          Submit Inspection
        </Button>
      </div>
    </section>
  );
}
