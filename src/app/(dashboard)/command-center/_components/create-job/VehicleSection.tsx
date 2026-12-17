'use client';

import { FOCUS_RING_INSET } from '@/components/ui/controlStates';
import type { AgreementFields } from '@/lib/agreementStatus';
import { useAgreementLookup } from '../../_lib/useAgreementLookup';
import AgreementField from './AgreementField';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import AccidentHoldAlert from '@/components/accidents/hold/AccidentHoldAlert';
import type { AccidentHold } from '@/lib/accidents/bookingHold';
import PreOpenAlert from '@/components/preopen/PreOpenAlert';
import type { PreOpenHint } from '@/components/preopen/usePreOpenStatus';
import FormField from '@/components/ui/form/FormField';
import { REPLACEMENT_DETAIL_KEYS, showReplacementDetails } from '../../_lib/jobFormFields';
import JobTextField from './JobTextField';
import type { FormSectionProps } from './formStyles';
import { sectionStyles } from './sectionStyles';

export type LookupState = 'idle' | 'loading' | 'hit' | 'miss';

interface VehicleSectionProps extends FormSectionProps {
  agreementReadOnly?: boolean;
  savedAgreement?: Partial<AgreementFields>;
  lookupState?: LookupState;
  /** Fleet autofill — fired when a plate is picked (Add job only). */
  onLookup?: (plate: string) => void;
  /** Open accident case on a plate this job would hand out (Add job only). */
  accidentHold?: AccidentHold | null;
  /** Pre-open hint for the own vehicle an Open Rental job delivers (Add job only). */
  preOpenState?: PreOpenHint | null;
}

const LOOKUP_HINT: Record<LookupState, string | undefined> = {
  idle: undefined,
  loading: 'Looking up fleet record…',
  hit: 'Fleet record found. Details filled in.',
  miss: 'No fleet record for this plate.',
};

/** Vehicle card: plate (fleet lookup), model, replacement decision, then replacement details after "Yes". */
export default function VehicleSection({ form, set, savedAgreement, agreementReadOnly, lookupState = 'idle', onLookup, accidentHold = null, preOpenState = null, mode = 'create', idPrefix = 'cj', layout }: VehicleSectionProps) {
  const id = (k: string) => `${idPrefix}-${k}`;
  const showDetails = showReplacementDetails(mode, form);
  const cls = sectionStyles(layout);
  const lookup = useAgreementLookup(
    agreementReadOnly ? '' : form.vehicleNumber ?? '',
    (agreementReadOnly ? savedAgreement?.agreementNo : form.agreementNo) ?? '',
    v => set('agreementNo', v), savedAgreement,
  );
  return (
    <section className={cls.section} aria-labelledby={id('sec-vehicle')}>
      <h3 id={id('sec-vehicle')} className={cls.title}>Vehicle</h3>
      <AccidentHoldAlert hold={accidentHold} className="mt-3" />
      <PreOpenAlert state={preOpenState} className="mt-3" />
      <div className={`${cls.gridTop} grid grid-cols-1 sm:grid-cols-2 gap-3`}>
        {/* A plate outside the fleet list is accepted only via the explicit "Use 'x'" row. */}
        <LookupCombobox
          kind="plate"
          id={id('vehicleNumber')}
          label="Vehicle plate"
          required
          value={form.vehicleNumber || ''}
          onChange={(v) => { if (!agreementReadOnly) lookup.changePlate(v); set('vehicleNumber', v); onLookup?.(v); }}
          placeholder="Search plate, e.g. SNU8247B"
          hint={LOOKUP_HINT[lookupState]}
        />
        <JobTextField id={id('vehicleModel')} label="Vehicle model" value={form.vehicleModel} onChange={(v) => set('vehicleModel', v)} />
        <AgreementField id={id('agreementNo')} lookup={lookup} readOnly={agreementReadOnly} />
        {mode === 'create' ? (
          <FormField label="Replacement vehicle" labelId={id('replacementDecision-label')} required>
            <ReplacementDecisionToggle decision={form.replacementDecision} set={set} labelId={id('replacementDecision-label')} />
          </FormField>
        ) : (
          <p className="self-end text-xs text-neutral-500">
            The replacement vehicle itself is assigned or removed on the job row.
          </p>
        )}
        {showDetails && <ReplacementDetails form={form} set={set} id={id} />}
      </div>
    </section>
  );
}

/** Replacement fields — only once a replacement is needed. */
function ReplacementDetails({ form, set, id }: Pick<FormSectionProps, 'form' | 'set'> & { id: (k: string) => string }) {
  return (
    <>
      <JobTextField
        id={id('vehReplRemarks')}
        label="Replacement remarks"
        multiline
        maxLength={500}
        placeholder="Notes about the replacement vehicle"
        value={form.vehReplRemarks}
        onChange={(v) => set('vehReplRemarks', v)}
        className="sm:col-span-2"
      />
      <JobTextField id={id('replacementVehicleModel')} label="Replacement model" value={form.replacementVehicleModel} onChange={(v) => set('replacementVehicleModel', v)} />
      <JobTextField id={id('backToBack')} label="Replacement back-to-back" value={form.backToBack} onChange={(v) => set('backToBack', v)} />
      <JobTextField id={id('rplVehLocation')} label="Replacement location" value={form.rplVehLocation} onChange={(v) => set('rplVehLocation', v)} />
    </>
  );
}

/**
 * Yes/No decision — same logic as the planner's REPL. VEHICLE column: Yes =
 * replacement needed (assign happens later on the job row); No = no
 * replacement. MANDATORY — the submit gate blocks until one side is picked.
 */
function ReplacementDecisionToggle({ decision, set, labelId }: { decision: string | undefined; set: FormSectionProps['set']; labelId: string }) {
  return (
    <div className="flex h-9 items-center gap-2">
      <div
        role="group"
        aria-labelledby={labelId}
        // flat-allow: Yes/No segmented control
        className="inline-flex h-full rounded-lg [&>button:first-child]:rounded-l-lg [&>button:last-child]:rounded-r-lg border border-neutral-200"
      >
        <button
          type="button"
          onClick={() => set('replacementDecision', decision === 'NEEDED' ? '' : 'NEEDED')}
          aria-pressed={decision === 'NEEDED'}
          title="Replacement vehicle needed"
          className={`interactive touch-hit inline-flex items-center px-4 text-xs font-semibold ${FOCUS_RING_INSET} ${decision === 'NEEDED' ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] [--color-focus:var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => {
            // "No" hides the replacement fields, so drop what was typed there.
            if (decision !== 'NONE') REPLACEMENT_DETAIL_KEYS.forEach((k) => set(k, ''));
            set('replacementDecision', decision === 'NONE' ? '' : 'NONE');
          }}
          aria-pressed={decision === 'NONE'}
          title="No replacement needed"
          className={`interactive touch-hit inline-flex items-center border-l border-neutral-200 px-4 text-xs font-semibold ${FOCUS_RING_INSET} ${decision === 'NONE' ? 'bg-inverse text-on-inverse [--color-focus:var(--color-on-inverse)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
        >
          No
        </button>
      </div>
    </div>
  );
}
