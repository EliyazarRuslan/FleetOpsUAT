'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import BreakdownSection from '@/components/mobile/breakdown/BreakdownSection';
import AssignReplacementModal from '@/app/(dashboard)/command-center/_components/AssignReplacementModal';
import WorkshopSection from '@/components/mobile/breakdown/WorkshopSection';
import ServiceInfoSection from '@/components/mobile/breakdown/ServiceInfoSection';
import {
  INITIAL_BREAKDOWN_STATE,
  validateBreakdown,
  type BreakdownFormState,
  type ValidationErrors,
} from '@/components/mobile/breakdown/types';

interface SrtFormModalProps {
  breakdownCaseId: string;
  vehicleNumber: string;
  vehicleModel: string | null;
  customerName: string | null;
  customerPhone: string | null;
  location: string | null;
  incidentType: string | null;
  onClose: () => void;
  /** Called after a successful save when the CCE chose "Save & Send Runner Link". */
  onSendRunnerLink: () => void;
}

/**
 * Desktop SRT form — the SAME 27-field form the runner sees on mobile,
 * rendered on the Recoveries page so the CCE keys in the information FIRST.
 * Saved to fc_breakdown_prefills; /api/mobile/assignments serves it back to
 * the mobile form as prefill, so the runner opens a completed form.
 */
export default function SrtFormModal({
  breakdownCaseId,
  vehicleNumber,
  vehicleModel,
  customerName,
  customerPhone,
  location,
  incidentType,
  onClose,
  onSendRunnerLink,
}: SrtFormModalProps) {
  useLockBodyScroll();
  const [state, setState] = useState<BreakdownFormState>(INITIAL_BREAKDOWN_STATE);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [seeded, setSeeded] = useState(false);
  const [saving, setSaving] = useState<'save' | 'send' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then. Escape
  // closes unless a save is in flight; when the replacement picker is stacked
  // on top, Escape belongs to it.
  useFocusTrap(mounted, overlayRef, {
    onEscape: () => {
      if (!saving && !pickerOpen) onClose();
    },
  });
  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- intentional SSR-safe portal mount gate; server renders null, client mounts via createPortal
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe portal gate; same pattern as SendToBreakdownRunnerModal
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; a lazy useState initializer would evaluate true on the client but false on the server and mismatch hydration
  }, []);

  const { data: existing, isLoading } = useQuery<Partial<BreakdownFormState> | null>({
    queryKey: ['breakdown-prefill', breakdownCaseId],
    queryFn: async () => {
      const res = await fetch(`/api/breakdowns/${breakdownCaseId}/prefill`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json.data;
    },
    staleTime: 0,
  });

  // Seed once: saved prefill wins, then case facts fill the blanks.
  if (!seeded && !isLoading) {
    setSeeded(true);
    setState((prev) => {
      const fromServer = (existing ?? {}) as Partial<BreakdownFormState>;
      const merged = { ...prev, ...fromServer };
      return {
        ...merged,
        vehicleNumber: merged.vehicleNumber || vehicleNumber,
        model: merged.model || (vehicleModel ?? ''),
        company: merged.company || (customerName ?? ''),
        callerName: merged.callerName || (customerName ?? ''),
        callerPhone: merged.callerPhone || (customerPhone ?? ''),
        location: merged.location || (location ?? ''),
        jobType: merged.jobType || (incidentType === 'ACCIDENT' ? 'ACCIDENT' : 'BREAKDOWN'),
      };
    });
  }

  const handleChange = <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key as keyof ValidationErrors];
      return next;
    });
  };

  const persist = async () => {
    const res = await fetch(`/api/breakdowns/${breakdownCaseId}/prefill`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
    }
    const json = await res.json().catch(() => ({}));
    if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
  };

  const handleSave = async (thenSend: boolean) => {
    // Sending the link requires the full picture; a draft save does not.
    if (thenSend) {
      const validation = validateBreakdown(state);
      if (Object.keys(validation).length > 0) {
        setErrors(validation);
        toast.error('Complete the required fields before sending the runner link');
        return;
      }
    }
    setSaving(thenSend ? 'send' : 'save');
    try {
      await persist();
      toast.success('SRT form saved');
      if (thenSend) onSendRunnerLink();
      else onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save SRT form');
    } finally {
      setSaving(null);
    }
  };

  if (!mounted) return null;

  const modal = (
    // react-doctor-disable-next-line react-doctor/click-events-have-key-events -- backdrop click-to-close is a pointer convenience; the keyboard equivalent is Escape, handled by the focus trap's onEscape above, and focus stays trapped inside the dialog panel
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={() => (saving ? undefined : onClose())}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires toast.success/error (z-[70] portal) on save that a top-layer native <dialog> shown via showModal() would occlude; keeps backdrop-click close, the Escape-disabled-while-saving guard, animate-fade-in/scale-in, and z-50 overlay stacking per the documented Dialog primitive rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="srt-form-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-2xl rounded-xl border border-neutral-200 bg-surface-raised shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-gb-alert,#c1272d)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
            SRT Job Information · Breakdown
          </p>
          <h2 id="srt-form-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            {vehicleNumber || 'Breakdown case'}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-300">
            Fill in the job details — the runner opens this form pre-completed on mobile.
          </p>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Spinner />
          </div>
        ) : (
          <div className="max-h-[65vh] space-y-6 overflow-y-auto p-5">
            <section>
              <h3 className="label-section mb-3 text-[var(--color-gb-ink-soft)]">Breakdown / Accident</h3>
              <BreakdownSection
                state={state}
                errors={errors}
                onChange={handleChange}
                disabled={!!saving}
                onPickReplacement={() => setPickerOpen(true)}
              />
            </section>
            <section>
              <h3 className="label-section mb-3 text-[var(--color-gb-ink-soft)]">Workshop Information</h3>
              <WorkshopSection state={state} onChange={handleChange} disabled={!!saving} />
            </section>
            <section>
              <h3 className="label-section mb-3 text-[var(--color-gb-ink-soft)]">Service Info</h3>
              <ServiceInfoSection state={state} onChange={handleChange} disabled={!!saving} />
            </section>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-5 py-3">
          <Button variant="ghost" onClick={onClose} disabled={!!saving}>
            Cancel
          </Button>
          <Button variant="outline" loading={saving === 'save'} disabled={!!saving || isLoading} onClick={() => handleSave(false)}>
            Save Draft
          </Button>
          <Button loading={saving === 'send'} disabled={!!saving || isLoading} onClick={() => handleSave(true)}>
            Save &amp; Send Runner Link
          </Button>
        </div>
      </div>
    </div>
  );

  return createPortal(
    <>
      {modal}
      {/* Stacks above the SRT modal's z-50 at z-[60].
          Assigning here is a real pool assignment (register sync + audit);
          the chosen plate is copied into the form's Replacement Vehicle field. */}
      {pickerOpen && (
        <AssignReplacementModal
          sourceVehicleNumber={state.vehicleNumber || vehicleNumber}
          breakdownCaseId={breakdownCaseId}
          onClose={() => setPickerOpen(false)}
          onAssigned={(v) => handleChange('replacementVehicle', v)}
        />
      )}
    </>,
    document.body,
  );
}
