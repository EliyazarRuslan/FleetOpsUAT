'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Page from '@/components/ui/Page';
import MobileInspectionForm from '@/components/inspection/MobileInspectionForm';
import ChecklistSection from './_components/ChecklistSection';
import DamagesSection from './_components/DamagesSection';
import InspectionHeader from './_components/InspectionHeader';
import InspectionLoadState, { type LoadStatus } from './_components/InspectionLoadState';
import PhotosSection from './_components/PhotosSection';
import SectionTabs from './_components/SectionTabs';
import SignaturesSection from './_components/SignaturesSection';
import SubmitSection from './_components/SubmitSection';
import { isEmptyInspection } from './_components/inspectionEmpty';
import type { InspectionData } from './_components/types';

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

  // --- Loading / Error / 404 / Timeout states ---
  if (status !== 'success' || !data) {
    return (
      <Page layout="flat">
        <InspectionLoadState status={status} error={error} onRetry={fetchData} />
      </Page>
    );
  }

  // Data loaded but contains no meaningful fields — surface a placeholder
  // instead of rendering an empty inspection shell.
  if (isEmptyInspection(data)) {
    return (
      <Page layout="flat">
        <InspectionLoadState status="notFound" error="" onRetry={fetchData} emptyRecord />
      </Page>
    );
  }

  const sections = [
    { id: 'photos', label: 'Photos', count: data.photos.length },
    { id: 'checklist', label: 'Checklist' },
    { id: 'damages', label: 'Damages', count: data.damages.length },
    { id: 'signatures', label: 'Notes & signatures' },
    { id: 'submit', label: 'Submit' },
  ];

  const isEditable = ['draft', 'in_progress'].includes(data.status);

  return (
    <Page layout="flat">
      {/* Header — stack vertically on mobile so the primary action is always
          reachable without horizontal scroll. Text wraps via flex-wrap and
          min-w-0 to prevent overflow on small screens. */}
      <InspectionHeader data={data} isEditable={isEditable} submitting={submitting} onSubmit={handleSubmit} />

      {/* Desktop: Section Tabs */}
      <SectionTabs sections={sections} activeSection={activeSection} onSelect={setActiveSection} />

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
    </Page>
  );
}
