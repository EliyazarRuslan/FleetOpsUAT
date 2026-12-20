'use client';

import { useState } from 'react';
import { ROUTE_STEP_TYPES, type AssignmentStatus, type NewJobRoute, type RouteStepType } from '../_lib/newJob';
import { canCreateRouteStep, newRouteStep, routeStepsOf } from '../_lib/routeDraft';
import RouteLocationFields from './RouteLocationFields';
import { RouteScheduleFields, RouteServiceTypePicker, RouteStatusPicker, RouteStepList, RouteStepPicker, type StatusCompletion } from './RouteItineraryParts';
import { useRouteDraft, useRouteLocation } from './useRouteItinerary';

/** A Transfer has no Stop or Wait steps. */
const TRANSFER_STEP_TYPES: readonly RouteStepType[] = ['Pickup', 'Drop-off'];

const newStepId = () => `route-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface RouteItineraryProps {
  /** The status the Assignment panel works out; shown, not picked, when given. */
  status?: AssignmentStatus;
  /** Every change to the service type or route steps, for Create job — called from the change itself. */
  onChange?: (route: NewJobRoute) => void;
  /** Start from a saved job's route (Edit Details) instead of blank. */
  initial?: NewJobRoute;
  /** Edit Job: the Completed status option. */
  completion?: StatusCompletion;
}

export default function RouteItinerary({ status: statusProp, onChange, initial, completion }: RouteItineraryProps = {}) {
  const [pickedStatus, setAssignmentStatus] = useState<AssignmentStatus>('Unassigned');
  const [pickedType, setType] = useState<RouteStepType>('Pickup');
  const { draft, update } = useRouteDraft(initial, onChange);
  const location = useRouteLocation();

  // Transfer: one PU date/time and DO time for the whole job, Pickup / Drop-off steps only.
  const transfer = draft.serviceType === 'Transfer';
  const stepTypes = transfer ? TRANSFER_STEP_TYPES : ROUTE_STEP_TYPES;
  const type: RouteStepType = stepTypes.includes(pickedType) ? pickedType : 'Pickup';
  const canCreate = canCreateRouteStep(draft, location.loc);

  function createStep() {
    if (!canCreate) return;
    update({ steps: [...draft.steps, newRouteStep(newStepId(), type, draft, location.loc, location.flight.eta)] });
    setType('Pickup');
    location.reset();
  }

  return (
    <div className="grid min-w-0 content-start gap-3">
      <RouteStatusPicker status={statusProp ?? pickedStatus} locked={Boolean(statusProp)} onPick={setAssignmentStatus} completion={completion} />
      <RouteServiceTypePicker value={draft.serviceType} onChange={(serviceType) => update({ serviceType })} />
      <section aria-labelledby="lj-route-heading" className="grid h-full min-w-0 content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-route-heading" className="text-xs !text-xs font-semibold text-ink">Route Information</h3>
        <RouteScheduleFields draft={draft} onChange={update} />
        <RouteLocationFields form={location} />
        <RouteStepPicker stepTypes={stepTypes} type={type} wide={!transfer} canCreate={canCreate} onType={setType} onCreate={createStep} />
        {location.address.query.isError && <p role="alert" className="text-2xs text-[var(--status-danger-fg)]">{location.address.query.error.message}</p>}
        <RouteStepList draft={draft} steps={routeStepsOf(draft)} onRemove={(id) => update({ steps: draft.steps.filter((entry) => entry.id !== id) })} />
      </section>
    </div>
  );
}
