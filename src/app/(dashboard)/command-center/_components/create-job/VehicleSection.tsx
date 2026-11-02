'use client';

import VehicleNumberField from '../VehicleNumberField';
import { CARD_CLS, INPUT_CLS, LABEL_CLS, REQ_MARK, TEXTAREA_CLS, type FormSectionProps } from './formStyles';

export type LookupState = 'idle' | 'loading' | 'hit' | 'miss';

interface VehicleSectionProps extends FormSectionProps {
  lookupState: LookupState;
  /** Fleet autofill — fired on plate pick and on leaving the plate field. */
  onLookup: (plate: string) => void;
}

/** Vehicle card: plate (with fleet lookup), model, replacement decision + details. */
export default function VehicleSection({ form, set, lookupState, onLookup }: VehicleSectionProps) {
  return (
    <section className={CARD_CLS} aria-labelledby="sec-vehicle">
      <p className="crm-caption">Section</p>
      <h3 id="sec-vehicle" className="crm-heading mt-1">Vehicle</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={LABEL_CLS} htmlFor="cj-vehicleNumber">Vehicle Number {REQ_MARK}</label>
          <VehicleNumberField
            id="cj-vehicleNumber"
            value={form.vehicleNumber || ''}
            onChange={(v) => set('vehicleNumber', v)}
            onPick={(plate) => onLookup(plate)}
            onBlur={(v) => onLookup(v)}
            placeholder="e.g. SNU8247B"
            inputCls={INPUT_CLS}
            required
          />
          {lookupState === 'loading' && <p className="mt-1 text-2xs text-neutral-400">Looking up fleet record…</p>}
          {lookupState === 'hit' && <p className="mt-1 text-2xs text-[var(--status-success-fg)]">Fleet record found — details filled in.</p>}
          {lookupState === 'miss' && <p className="mt-1 text-2xs text-neutral-400">No fleet record for this plate.</p>}
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-vehicleModel">Vehicle Model</label>
          <input id="cj-vehicleModel" value={form.vehicleModel || ''} onChange={(e) => set('vehicleModel', e.target.value)} className={INPUT_CLS} />
        </div>
        <div>
          <span className={LABEL_CLS} id="cj-replacementDecision-label">Repl. Vehicle{REQ_MARK}</span>
          <ReplacementDecisionToggle decision={form.replacementDecision} set={set} />
        </div>
        <div className="sm:col-span-2">
          <label className={LABEL_CLS} htmlFor="cj-vehReplRemarks">Veh Repl Remarks</label>
          <textarea
            id="cj-vehReplRemarks"
            value={form.vehReplRemarks || ''}
            onChange={(e) => set('vehReplRemarks', e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Notes about the replacement vehicle"
            className={TEXTAREA_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-replacementVehicleModel">Replacement Model</label>
          <input id="cj-replacementVehicleModel" value={form.replacementVehicleModel || ''} onChange={(e) => set('replacementVehicleModel', e.target.value)} className={INPUT_CLS} />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-backToBack">Back-To-Back</label>
          <input id="cj-backToBack" value={form.backToBack || ''} onChange={(e) => set('backToBack', e.target.value)} className={INPUT_CLS} />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-rplVehLocation">Rpl Veh Location</label>
          <input id="cj-rplVehLocation" value={form.rplVehLocation || ''} onChange={(e) => set('rplVehLocation', e.target.value)} className={INPUT_CLS} />
        </div>
      </div>
    </section>
  );
}

/**
 * Yes/No decision — same logic as the planner's REPL. VEHICLE column: Yes =
 * replacement needed (assign happens later on the job row); No = no
 * replacement. MANDATORY — the submit gate blocks until one side is picked.
 */
function ReplacementDecisionToggle({ decision, set }: { decision: string | undefined; set: FormSectionProps['set'] }) {
  return (
    <div className="flex h-9 items-center gap-2">
      <div
        role="group"
        aria-labelledby="cj-replacementDecision-label"
        className="inline-flex h-full overflow-hidden rounded-lg border border-neutral-200"
      >
        <button
          type="button"
          onClick={() => set('replacementDecision', decision === 'NEEDED' ? '' : 'NEEDED')}
          aria-pressed={decision === 'NEEDED'}
          title="Replacement vehicle needed"
          className={`interactive inline-flex items-center px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40 ${decision === 'NEEDED' ? 'bg-[var(--color-primary)] text-black' : 'text-neutral-700 hover:bg-neutral-50'}`}
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => set('replacementDecision', decision === 'NONE' ? '' : 'NONE')}
          aria-pressed={decision === 'NONE'}
          title="No replacement needed"
          className={`interactive inline-flex items-center border-l border-neutral-200 px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink ${decision === 'NONE' ? 'bg-inverse text-on-inverse' : 'text-neutral-700 hover:bg-neutral-50'}`}
        >
          No
        </button>
      </div>
    </div>
  );
}
