'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import type { ReactNode } from 'react';
import { formatHrs } from '@/lib/limousineTrip';
import { ROUTE_SERVICE_TYPES, type AssignmentStatus, type RouteServiceType, type RouteStep, type RouteStepType } from '../_lib/newJob';
import { scheduleValidity, type RouteDraft } from '../_lib/routeDraft';
import { jobStatusClass } from '../_lib/statusStyle';
import { ROUTE_INPUT_CLASS as inputClass, ROUTE_LABEL_CLASS as labelClass, routeOptionClass } from './routeStyles';

const ASSIGNMENT_STATUSES: readonly AssignmentStatus[] = ['Unassigned', 'Assigned', 'Farm-Out Assigned'];
/** Fill of the selected status — the module's status tones. */
const SELECTED_STATUS_CLASS: Record<AssignmentStatus, string> = {
  Unassigned: jobStatusClass('UNASSIGNED'),
  Assigned: jobStatusClass('ASSIGNED'),
  'Farm-Out Assigned': jobStatusClass('FARM_OUT'),
};

/** Edit Job only: the Completed option. `saved` = already Completed (locked); `canComplete` = the job is Assigned. */
export interface StatusCompletion { completed: boolean; saved: boolean; canComplete: boolean; onToggle: () => void }

const UNSELECTED_STATUS_CLASS = 'text-neutral-700 hover:bg-[var(--color-muted-bg)]';

function completedTitle({ saved, canComplete, completed }: StatusCompletion): string {
  if (saved) return 'This job is Completed — it stays Completed';
  if (!canComplete) return 'Only an Assigned job can be marked Completed';
  return completed ? 'Marked Completed on Save changes — click to undo' : 'Mark this job Completed (on Save changes)';
}

/** Status: shown, not picked, when the Assignment panel works it out (`locked`). Editing adds Completed. */
export function RouteStatusPicker({ status, locked, onPick, completion }: {
  status: AssignmentStatus; locked: boolean; onPick: (status: AssignmentStatus) => void; completion?: StatusCompletion;
}) {
  const completed = Boolean(completion?.completed);
  const completedDisabled = !completion || completion.saved || (!completion.canComplete && !completed);
  return (
    <section aria-labelledby="lj-assignment-status-heading" className="grid gap-2 rounded-lg border border-[var(--color-warm-border)] p-3">
      <h3 id="lj-assignment-status-heading" className="text-xs font-semibold text-ink">Status</h3>
      <div role="radiogroup" aria-labelledby="lj-assignment-status-heading" className={`-mt-1 grid ${completion ? 'grid-cols-4' : 'grid-cols-3'} gap-1 rounded-lg border border-[var(--color-warm-border)] p-1`}>
        {ASSIGNMENT_STATUSES.map((option) => {
          const selected = !completed && status === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={locked || completion?.saved || undefined}
              title={completion?.saved ? 'This job is Completed — it stays Completed' : locked ? 'Set by Assignment and Vehicle — Assigned once every field is filled' : undefined}
              onClick={() => {
                if (completion?.saved) return;
                // A pending Completed is undone by picking the job's own status again.
                if (completed && option === status) { completion?.onToggle(); return; }
                if (!locked) onPick(option);
              }}
              className={`interactive touch-hit rounded-md px-2 py-1.5 text-xs font-semibold ${selected ? SELECTED_STATUS_CLASS[option] : UNSELECTED_STATUS_CLASS}`}
            >
              {option}
            </button>
          );
        })}
        {completion && (
          <button
            type="button"
            role="radio"
            aria-checked={completed}
            aria-disabled={completedDisabled || undefined}
            title={completedTitle(completion)}
            onClick={() => { if (!completedDisabled) completion.onToggle(); }}
            className={`interactive touch-hit rounded-md px-2 py-1.5 text-xs font-semibold ${completed ? jobStatusClass('COMPLETED') : `${UNSELECTED_STATUS_CLASS} ${completedDisabled ? DISABLED_CONTROL : ''}`}`}
          >
            Completed
          </button>
        )}
      </div>
    </section>
  );
}

export function RouteServiceTypePicker({ value, onChange }: { value: RouteServiceType; onChange: (value: RouteServiceType) => void }) {
  return (
    <section aria-labelledby="lj-route-service-type-heading" className="grid gap-2 rounded-lg border border-[var(--color-warm-border)] p-3">
      <h3 id="lj-route-service-type-heading" className="text-xs font-semibold text-ink">Service Type</h3>
      <div role="radiogroup" aria-labelledby="lj-route-service-type-heading" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
        {ROUTE_SERVICE_TYPES.map((option) => (
          <button key={option} type="button" role="radio" aria-checked={value === option} onClick={() => onChange(option)} className={`dashboard-touch ${routeOptionClass(value === option)}`}>
            {option}
          </button>
        ))}
      </div>
    </section>
  );
}

const digits4 = (value: string) => value.replace(/\D/g, '').slice(0, 4);

/** PU Date · PU Time · DO Time (HHMM, 24-hour). */
export function RouteScheduleFields({ draft, onChange }: { draft: RouteDraft; onChange: (patch: Partial<RouteDraft>) => void }) {
  const { pickupTimeValid, dropoffTimeValid } = scheduleValidity(draft);
  return (
    <div className="grid grid-cols-3 gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-pickup-date" className={labelClass}>PU Date</label>
        <input id="lj-route-pickup-date" type="date" required aria-required="true" className={inputClass} value={draft.pickupDate} onChange={(event) => onChange({ pickupDate: event.target.value })} />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-pickup-time" className={labelClass}>PU Time</label>
        <input id="lj-route-pickup-time" type="text" inputMode="numeric" autoComplete="off" maxLength={4} required aria-required="true" aria-invalid={Boolean(draft.pickupTime) && !pickupTimeValid} className={inputClass} value={draft.pickupTime} onChange={(event) => onChange({ pickupTime: digits4(event.target.value) })} />
        {draft.pickupTime.length === 4 && !pickupTimeValid && <p className="text-2xs text-[var(--status-danger-fg)]">Use 0000–2359</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-dropoff-time" className={labelClass}>DO Time</label>
        <input id="lj-route-dropoff-time" type="text" inputMode="numeric" autoComplete="off" maxLength={4} aria-invalid={Boolean(draft.dropoffTime) && !dropoffTimeValid} className={inputClass} value={draft.dropoffTime} onChange={(event) => onChange({ dropoffTime: digits4(event.target.value) })} />
        {draft.dropoffTime.length === 4 && !dropoffTimeValid && <p className="text-2xs text-[var(--status-danger-fg)]">Use 0000–2359</p>}
      </div>
    </div>
  );
}

/** Step type and Create share one row. */
export function RouteStepPicker({ stepTypes, type, wide, canCreate, onType, onCreate }: {
  stepTypes: readonly RouteStepType[]; type: RouteStepType; wide: boolean; canCreate: boolean;
  onType: (type: RouteStepType) => void; onCreate: () => void;
}) {
  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className={labelClass}>Step</legend>
      <div className="flex items-center gap-2">
        <div role="radiogroup" aria-label="Step" className={`grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1 ${wide ? 'sm:grid-cols-4' : ''}`}>
          {stepTypes.map((stepType) => (
            <button key={stepType} type="button" role="radio" aria-checked={type === stepType} onClick={() => onType(stepType)} className={`dashboard-touch ${routeOptionClass(type === stepType)}`}>
              {stepType}
            </button>
          ))}
        </div>
        <button type="button" onClick={onCreate} disabled={!canCreate} className={`interactive dashboard-touch rounded-lg bg-[var(--color-primary)] shrink-0 self-stretch px-4 text-xs font-semibold text-[var(--color-on-primary)] ${DISABLED_CONTROL}`}>
          Create
        </button>
      </div>
    </fieldset>
  );
}

function DetailRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[max-content_1fr] gap-x-2">
      <dt>{term}</dt>{children}
    </div>
  );
}

function RouteStepItem({ step, index, transfer, onRemove }: { step: RouteStep; index: number; transfer: boolean; onRemove: () => void }) {
  return (
    <li className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-2 text-xs">
      <div className="grid gap-1">
        <h4 className="font-semibold text-ink">{index + 1}. {step.type}</h4>
        {!transfer && <span className="text-neutral-700">PU: {step.pickupDate} {formatHrs(step.pickupTime)}{step.dropoffTime ? ` · DO: ${formatHrs(step.dropoffTime)}` : ''}</span>}
        <dl className="grid gap-0.5 text-neutral-700">
          {step.locationType === 'Airport' ? (
            <>
              <DetailRow term="Airport Name:"><dd className="break-words">{step.airportName}</dd></DetailRow>
              <DetailRow term="Flight:"><dd className="break-words">{step.flight}</dd></DetailRow>
              {step.eta && <DetailRow term="ETA (reference):"><dd className="break-words">{step.eta}</dd></DetailRow>}
            </>
          ) : (
            <>
              <DetailRow term="Location Description:"><dd className="break-words">{step.description || '—'}</dd></DetailRow>
              <DetailRow term="Street Address:"><dd className="break-words">{step.street || '—'}</dd></DetailRow>
              <DetailRow term="ZIP/POS:"><dd>{step.postal || '—'}</dd></DetailRow>
            </>
          )}
          <DetailRow term="Notes:"><dd className="break-words">{step.notes || '—'}</dd></DetailRow>
        </dl>
      </div>
      <button type="button" aria-label={`Remove itinerary step ${index + 1}`} onClick={onRemove} className="interactive touch-hit rounded-md px-1 text-neutral-600 hover:text-ink">
        Remove
      </button>
    </li>
  );
}

/** The route as built: (Transfer) the job's schedule once, then the steps. */
export function RouteStepList({ draft, steps, onRemove }: { draft: RouteDraft; steps: RouteStep[]; onRemove: (id: string) => void }) {
  const transfer = draft.serviceType === 'Transfer';
  const { pickupTimeValid, dropoffTimeValid } = scheduleValidity(draft);
  return (
    <fieldset className="grid min-h-24 content-start gap-2 rounded-lg border border-[var(--color-warm-border)] p-2">
      <legend className={`${labelClass} px-1`}>Route</legend>
      {transfer && (
        <p aria-label="Job schedule" className="rounded-lg border border-[var(--color-warm-border)] px-2 py-1.5 text-xs font-semibold text-ink">
          {draft.pickupDate && pickupTimeValid
            ? <>PU: {draft.pickupDate} {formatHrs(draft.pickupTime)}{draft.dropoffTime && dropoffTimeValid ? ` · DO: ${formatHrs(draft.dropoffTime)}` : ''}</>
            : <span className="font-normal text-neutral-500">Set the PU Date and PU Time above.</span>}
        </p>
      )}
      {steps.length > 0 ? (
        <ol aria-label="Route itinerary" className="grid gap-2">
          {steps.map((step, index) => <RouteStepItem key={step.id} step={step} index={index} transfer={transfer} onRemove={() => onRemove(step.id)} />)}
        </ol>
      ) : <div aria-label="Empty route" className="min-h-12" />}
    </fieldset>
  );
}
