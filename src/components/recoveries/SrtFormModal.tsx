'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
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
  /** Called after a successful save when the CCE chose "Save & send SRT link". */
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
  const [state, setState] = useState<BreakdownFormState>(INITIAL_BREAKDOWN_STATE);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [seeded, setSeeded] = useState(false);
  const [saving, setSaving] = useState<'save' | 'send' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Anything typed since the form opened — closing then asks first.
  const [touched, setTouched] = useState(false);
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
    setTouched(true);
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
        toast.error('Complete the required fields before sending the SRT link');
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

  const busy = Boolean(saving);
  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={modalTitle('SRT job information', vehicleNumber)}
        description="Fill in the job details — the SRT opens this form already completed on mobile."
        dirty={touched && !busy}
        padded={false}
        footer={
          <ModalFooter
            primaryLabel="Save & send SRT link"
            onPrimary={() => void handleSave(true)}
            loading={saving === 'send'}
            disabled={busy || isLoading}
            secondary={
              <Button variant="outline" loading={saving === 'save'} disabled={busy || isLoading} onClick={() => void handleSave(false)}>
                Save draft
              </Button>
            }
          />
        }
      >
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Spinner />
          </div>
        ) : (
          <div className="space-y-6 px-6 py-5">
            <section>
              <h3 className="section-title mb-3">Breakdown / accident</h3>
              <BreakdownSection state={state} errors={errors} onChange={handleChange} disabled={busy} onPickReplacement={() => setPickerOpen(true)} />
            </section>
            <section>
              <h3 className="section-title mb-3">Workshop information</h3>
              <WorkshopSection state={state} onChange={handleChange} disabled={busy} />
            </section>
            <section>
              <h3 className="section-title mb-3">Service info</h3>
              <ServiceInfoSection state={state} onChange={handleChange} disabled={busy} />
            </section>
          </div>
        )}
      </Modal>
      {/* Assigning here is a real pool assignment (register sync + audit);
          the chosen plate is copied into the form's replacement vehicle field. */}
      {pickerOpen && (
        <AssignReplacementModal
          sourceVehicleNumber={state.vehicleNumber || vehicleNumber}
          breakdownCaseId={breakdownCaseId}
          onClose={() => setPickerOpen(false)}
          onAssigned={(v) => handleChange('replacementVehicle', v)}
        />
      )}
    </>
  );
}
