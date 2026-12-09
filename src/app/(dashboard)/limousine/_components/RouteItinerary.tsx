'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import { bestTime, type FlightStatus } from '@/lib/flightStatus';
import { FLIGHT_NO_RE, formatHrs, normalizeFlightNo, PICKUP_HHMM_RE } from '@/lib/limousineTrip';
import {
  ROUTE_LOCATION_TYPES, ROUTE_SERVICE_TYPES as SERVICE_TYPES, ROUTE_STEP_TYPES,
  type AssignmentStatus, type NewJobRoute, type RouteLocationType, type RouteServiceType as ServiceType, type RouteStep, type RouteStepType,
} from '../_lib/newJob';
import { jobStatusClass } from '../_lib/statusStyle';

const ASSIGNMENT_STATUSES: readonly AssignmentStatus[] = ['Unassigned', 'Assigned', 'Farm-Out Assigned'];
/** A Transfer has no Stop or Wait steps. */
const TRANSFER_STEP_TYPES: readonly RouteStepType[] = ['Pickup', 'Drop-off'];
/** Fill of the selected status — the module's status tones. */
const SELECTED_STATUS_CLASS: Record<AssignmentStatus, string> = {
  Unassigned: jobStatusClass('UNASSIGNED'),
  Assigned: jobStatusClass('ASSIGNED'),
  'Farm-Out Assigned': jobStatusClass('FARM_OUT'),
};

interface AddressSuggestion {
  address: string;
  postal: string;
}

interface AddressSearchResponse {
  success: boolean;
  data: AddressSuggestion[];
}

const inputClass = 'dashboard-control h-8 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2 !text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';
const labelClass = 'label-th !text-2xs';

interface RouteItineraryProps {
  /** The status the Assignment panel works out; shown, not picked, when given. */
  status?: AssignmentStatus;
  /** Every change to the service type or route steps, for Create job. */
  onChange?: (route: NewJobRoute) => void;
  /** Start from a saved job's route (Edit Details) instead of blank. */
  initial?: NewJobRoute;
}

export default function RouteItinerary({ status: statusProp, onChange, initial }: RouteItineraryProps = {}) {
  const [pickedStatus, setAssignmentStatus] = useState<AssignmentStatus>('Unassigned');
  const assignmentStatus = statusProp ?? pickedStatus;
  const [pickedType, setType] = useState<RouteStepType>('Pickup');
  const [serviceType, setServiceType] = useState<ServiceType>(initial?.serviceType ?? 'Transfer');
  // A saved job starts from its own PU date/time and DO time.
  const initialStart = initial?.steps.find((s) => s.type !== 'Wait');
  const [pickupDate, setPickupDate] = useState(initialStart?.pickupDate ?? '');
  const [pickupTime, setPickupTime] = useState(initialStart?.pickupTime ?? '');
  const [dropoffTime, setDropoffTime] = useState(() => [...(initial?.steps ?? [])].reverse().find((s) => s.dropoffTime)?.dropoffTime ?? '');
  const [locationType, setLocationType] = useState<RouteLocationType>('Address');
  const [description, setDescription] = useState('');
  const [postal, setPostal] = useState('');
  const [street, setStreet] = useState('');
  const [airportName, setAirportName] = useState('');
  const [flight, setFlight] = useState('');
  const [notes, setNotes] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchField, setSearchField] = useState<'postal' | 'street' | null>(null);
  const [steps, setSteps] = useState<RouteStep[]>(initial?.steps ?? []);
  const lastAutoFilledPostal = useRef('');
  const debouncedSearch = useDebounced(searchText.trim());
  const flightNo = normalizeFlightNo(flight);
  const debouncedFlightNo = useDebounced(flightNo, 600);

  const addressSearch = useQuery<AddressSearchResponse>({
    queryKey: ['limousine-route-address-search', debouncedSearch],
    queryFn: async () => {
      const response = await fetch(`/api/onemap/search?q=${encodeURIComponent(debouncedSearch)}`);
      if (!response.ok) throw new Error('Unable to search Singapore addresses');
      const result = await response.json() as AddressSearchResponse;
      if (!result.success) throw new Error('Unable to search Singapore addresses');
      return result;
    },
    enabled: searchField !== null && debouncedSearch.length >= 3,
  });

  const flightStatus = useQuery<FlightStatus>({
    queryKey: ['limousine-route-flight-status', debouncedFlightNo],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/flight-status?flight=${encodeURIComponent(debouncedFlightNo)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || 'Flight lookup failed');
      return result.data as FlightStatus;
    },
    enabled: locationType === 'Airport' && FLIGHT_NO_RE.test(debouncedFlightNo),
    staleTime: 5 * 60_000,
    retry: false,
  });

  // Transfer: one PU date/time and DO time for the whole job (the schedule above
  // the route), Pickup / Drop-off steps only. A Stop counts as another Pickup and
  // Waits are left out — both come back if the job is switched to Disposal.
  const transfer = serviceType === 'Transfer';
  const stepTypes = transfer ? TRANSFER_STEP_TYPES : ROUTE_STEP_TYPES;
  const type: RouteStepType = stepTypes.includes(pickedType) ? pickedType : 'Pickup';
  const routeSteps = useMemo<RouteStep[]>(() => (transfer
    ? steps.filter((s) => s.type !== 'Wait').map((s, i, all) => ({
      ...s,
      type: s.type === 'Stop' ? 'Pickup' : s.type,
      pickupDate,
      pickupTime,
      dropoffTime: i === all.length - 1 ? dropoffTime : '',
    }))
    : steps), [transfer, steps, pickupDate, pickupTime, dropoffTime]);

  useEffect(() => {
    onChange?.({ serviceType, steps: routeSteps });
  }, [onChange, serviceType, routeSteps]);

  const suggestions = addressSearch.data?.data ?? [];
  const currentFlight = flightNo === debouncedFlightNo && flightStatus.data?.flight === flightNo
    ? flightStatus.data
    : null;
  const arrivalTime = currentFlight ? bestTime(currentFlight.arrival) : null;
  const pickupTimeValid = PICKUP_HHMM_RE.test(pickupTime);
  const dropoffTimeValid = !dropoffTime || PICKUP_HHMM_RE.test(dropoffTime);
  const exactPostalSuggestion = searchField === 'postal' && /^\d{6}$/.test(postal)
    ? suggestions.find((suggestion) => suggestion.postal === postal)
    : undefined;

  useEffect(() => {
    if (!exactPostalSuggestion || lastAutoFilledPostal.current === postal) return;
    lastAutoFilledPostal.current = postal;
    setStreet(exactPostalSuggestion.address);
  }, [exactPostalSuggestion, postal]);

  function searchAddresses(field: 'postal' | 'street', value: string) {
    setSearchField(field);
    setSearchText(value.length <= 100 ? value : '');
  }

  function chooseAddress(suggestion: AddressSuggestion) {
    setPostal(suggestion.postal);
    setStreet(suggestion.address);
    setSearchField(null);
    setSearchText('');
  }

  const hasLocation = locationType === 'Address'
    ? Boolean(description.trim() || postal.trim() || street.trim())
    : Boolean(airportName.trim() && flight.trim());
  // A Transfer step takes the job's schedule, so it needs only a location; a
  // Disposal step carries its own PU / DO times.
  const canCreate = hasLocation && (transfer || (Boolean(pickupDate) && pickupTimeValid && dropoffTimeValid));

  function createStep() {
    if (!canCreate) return;
    setSteps((current) => [...current, {
      id: `route-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      locationType,
      pickupDate,
      pickupTime,
      dropoffTime,
      description: description.trim(),
      postal: postal.trim(),
      street: street.trim(),
      airportName: airportName.trim(),
      flight: flight.trim(),
      eta: arrivalTime ? `${arrivalTime.time} (${arrivalTime.kind})` : '',
      notes: notes.trim(),
    }]);
    setType('Pickup');
    setLocationType('Address');
    setDescription('');
    setPostal('');
    setStreet('');
    setAirportName('');
    setFlight('');
    setNotes('');
    setSearchField(null);
    setSearchText('');
    lastAutoFilledPostal.current = '';
  }

  const showSuggestions = searchField !== null
    && debouncedSearch.length >= 3
    && addressSearch.isSuccess
    && !addressSearch.isFetching
    && suggestions.length > 0;

  return (
    <div className="grid min-w-0 content-start gap-3">
      <section aria-labelledby="lj-assignment-status-heading" className="grid gap-2 rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-assignment-status-heading" className="text-xs font-semibold text-ink">Status</h3>
        <div role="radiogroup" aria-labelledby="lj-assignment-status-heading" className="-mt-1 grid grid-cols-3 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
          {ASSIGNMENT_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={assignmentStatus === status}
              aria-disabled={Boolean(statusProp) || undefined}
              title={statusProp ? 'Set by Assignment and Vehicle — Assigned once every field is filled' : undefined}
              onClick={() => { if (!statusProp) setAssignmentStatus(status); }}
              className={`interactive rounded-md px-2 py-1.5 text-xs font-semibold ${assignmentStatus === status ? SELECTED_STATUS_CLASS[status] : 'text-neutral-700 hover:bg-[var(--color-muted-bg)]'}`}
            >
              {status}
            </button>
          ))}
        </div>
      </section>
      <section aria-labelledby="lj-route-service-type-heading" className="grid gap-2 rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-route-service-type-heading" className="text-xs font-semibold text-ink">Service Type</h3>
        <div role="radiogroup" aria-labelledby="lj-route-service-type-heading" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
          {SERVICE_TYPES.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={serviceType === option}
              onClick={() => setServiceType(option)}
              className={`interactive rounded-md px-2 py-1.5 text-xs font-semibold ${serviceType === option ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-100'}`}
            >
              {option}
            </button>
          ))}
        </div>
      </section>
      <section aria-labelledby="lj-route-heading" className="grid h-full min-w-0 content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-route-heading" className="text-xs !text-xs font-semibold text-ink">Route Information</h3>
      <div className="grid grid-cols-3 gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="lj-route-pickup-date" className={labelClass}>PU Date</label>
          <input id="lj-route-pickup-date" type="date" required aria-required="true" className={inputClass} value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="lj-route-pickup-time" className={labelClass}>PU Time</label>
          <input id="lj-route-pickup-time" type="text" inputMode="numeric" autoComplete="off" maxLength={4} required aria-required="true" aria-invalid={Boolean(pickupTime) && !pickupTimeValid} className={inputClass} value={pickupTime} onChange={(event) => setPickupTime(event.target.value.replace(/\D/g, '').slice(0, 4))} />
          {pickupTime.length === 4 && !pickupTimeValid && <p className="text-2xs text-[var(--status-danger-fg)]">Use 0000–2359</p>}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="lj-route-dropoff-time" className={labelClass}>DO Time</label>
          <input id="lj-route-dropoff-time" type="text" inputMode="numeric" autoComplete="off" maxLength={4} aria-invalid={Boolean(dropoffTime) && !dropoffTimeValid} className={inputClass} value={dropoffTime} onChange={(event) => setDropoffTime(event.target.value.replace(/\D/g, '').slice(0, 4))} />
          {dropoffTime.length === 4 && !dropoffTimeValid && <p className="text-2xs text-[var(--status-danger-fg)]">Use 0000–2359</p>}
        </div>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className={labelClass}>Location Type</legend>
        <div role="radiogroup" aria-label="Route information type" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
          {ROUTE_LOCATION_TYPES.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={locationType === option}
              onClick={() => {
                setLocationType(option);
                setSearchField(null);
                setSearchText('');
              }}
              className={`interactive rounded-md px-2 py-1.5 text-xs font-semibold ${locationType === option ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-100'}`}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
      {locationType === 'Address' ? (
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor="lj-route-description" className={labelClass}>Location Description</label>
            <input id="lj-route-description" className={inputClass} maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} />
          </div>
          <div className={`relative z-10 flex flex-col gap-1 ${searchField === 'postal' ? 'z-30' : ''}`}>
            <label htmlFor="lj-route-postal" className={labelClass}>ZIP/POS</label>
            <input
              id="lj-route-postal"
              className={inputClass}
              inputMode="numeric"
              maxLength={6}
              autoComplete="postal-code"
              value={postal}
              onChange={(event) => {
                const next = event.target.value.replace(/\D/g, '').slice(0, 6);
                setPostal(next);
                lastAutoFilledPostal.current = '';
                searchAddresses('postal', next);
              }}
              onBlur={() => setTimeout(() => setSearchField((current) => current === 'postal' ? null : current), 150)}
            />
            {showSuggestions && searchField === 'postal' && (
              <ul role="listbox" aria-label="Address suggestions" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
                {suggestions.map((suggestion) => (
                  <li key={`${suggestion.postal}-${suggestion.address}`}>
                    <button type="button" role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseAddress(suggestion)} className="interactive block w-full px-2 py-1.5 text-left !text-xs text-ink hover:bg-[var(--color-muted-bg)]">
                      {suggestion.address}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={`relative z-10 flex flex-col gap-1 ${searchField === 'street' ? 'z-30' : ''}`}>
            <label htmlFor="lj-route-street" className={labelClass}>Street Address</label>
            <input
              id="lj-route-street"
              className={inputClass}
              maxLength={500}
              autoComplete="street-address"
              value={street}
              onChange={(event) => {
                setStreet(event.target.value);
                searchAddresses('street', event.target.value);
              }}
              onBlur={() => setTimeout(() => setSearchField((current) => current === 'street' ? null : current), 150)}
            />
            {showSuggestions && searchField === 'street' && (
              <ul role="listbox" aria-label="Address suggestions" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
                {suggestions.map((suggestion) => (
                  <li key={`${suggestion.postal}-${suggestion.address}`}>
                    <button type="button" role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseAddress(suggestion)} className="interactive block w-full px-2 py-1.5 text-left !text-xs text-ink hover:bg-[var(--color-muted-bg)]">
                      {suggestion.address}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-3 gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="lj-route-airport-name" className={labelClass}>Airport Name</label>
            <input id="lj-route-airport-name" className={inputClass} maxLength={200} autoComplete="off" value={airportName} onChange={(event) => setAirportName(event.target.value)} />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="lj-route-flight" className={labelClass}>Flight</label>
            <input id="lj-route-flight" className={inputClass} maxLength={20} autoComplete="off" value={flight} onChange={(event) => setFlight(event.target.value.toUpperCase())} />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="lj-route-eta" className={labelClass}>ETA</label>
            <output id="lj-route-eta" aria-live="polite" className={`${inputClass} flex min-w-0 items-center overflow-hidden text-ellipsis whitespace-nowrap`}>
              {flightNo !== debouncedFlightNo
                ? 'Waiting for flight number…'
                : flightStatus.isFetching
                  ? 'Looking up…'
                  : arrivalTime
                    ? `${arrivalTime.time} (${arrivalTime.kind})`
                    : FLIGHT_NO_RE.test(flightNo)
                      ? 'No ETA available'
                      : '—'}
            </output>
            {flightStatus.isError && flightNo === debouncedFlightNo && (
              <p role="alert" className="text-2xs text-[var(--status-danger-fg)]">{flightStatus.error.message}</p>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="lj-route-notes" className={labelClass}>Notes (optional)</label>
        <input id="lj-route-notes" className={inputClass} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>
      <fieldset className="grid min-w-0 gap-3">
        <legend className={labelClass}>Step</legend>
        {/* Step type and Create share one row. */}
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Step" className={`grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1 ${transfer ? '' : 'sm:grid-cols-4'}`}>
            {stepTypes.map((stepType) => (
              <button
                key={stepType}
                type="button"
                role="radio"
                aria-checked={type === stepType}
                onClick={() => setType(stepType)}
                className={`interactive rounded-md px-2 py-1.5 text-xs font-semibold ${type === stepType ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-100'}`}
              >
                {stepType}
              </button>
            ))}
          </div>
          <button type="button" onClick={createStep} disabled={!canCreate} className="interactive rounded-lg bg-[var(--color-primary)] shrink-0 self-stretch px-4 text-xs font-semibold text-[var(--color-on-primary)] disabled:cursor-not-allowed disabled:opacity-50">
            Create
          </button>
        </div>
      </fieldset>
      {addressSearch.isError && <p role="alert" className="text-2xs text-[var(--status-danger-fg)]">{addressSearch.error.message}</p>}
      <fieldset className="grid min-h-24 content-start gap-2 rounded-lg border border-[var(--color-warm-border)] p-2">
        <legend className={`${labelClass} px-1`}>Route</legend>
        {/* Transfer: the job's schedule once, above the steps. */}
        {transfer && (
          <p aria-label="Job schedule" className="rounded-lg border border-[var(--color-warm-border)] px-2 py-1.5 text-xs font-semibold text-ink">
            {pickupDate && pickupTimeValid
              ? <>PU: {pickupDate} {formatHrs(pickupTime)}{dropoffTime && dropoffTimeValid ? ` · DO: ${formatHrs(dropoffTime)}` : ''}</>
              : <span className="font-normal text-neutral-500">Set the PU Date and PU Time above.</span>}
          </p>
        )}
        {routeSteps.length > 0 ? (
          <ol aria-label="Route itinerary" className="grid gap-2">
            {routeSteps.map((step, index) => (
              <li key={step.id} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-2 text-xs">
                <div className="grid gap-1">
                  <h4 className="font-semibold text-ink">{index + 1}. {step.type}</h4>
                  {!transfer && <span className="text-neutral-700">PU: {step.pickupDate} {formatHrs(step.pickupTime)}{step.dropoffTime ? ` · DO: ${formatHrs(step.dropoffTime)}` : ''}</span>}
                  <dl className="grid gap-0.5 text-neutral-700">
                    {step.locationType === 'Airport' ? (
                      <>
                        <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                          <dt>Airport Name:</dt><dd className="break-words">{step.airportName}</dd>
                        </div>
                        <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                          <dt>Flight:</dt><dd className="break-words">{step.flight}</dd>
                        </div>
                        {step.eta && (
                          <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                            <dt>ETA (reference):</dt><dd className="break-words">{step.eta}</dd>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                          <dt>Location Description:</dt><dd className="break-words">{step.description || '—'}</dd>
                        </div>
                        <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                          <dt>Street Address:</dt><dd className="break-words">{step.street || '—'}</dd>
                        </div>
                        <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                          <dt>ZIP/POS:</dt><dd>{step.postal || '—'}</dd>
                        </div>
                      </>
                    )}
                    <div className="grid grid-cols-[max-content_1fr] gap-x-2">
                      <dt>Notes:</dt><dd className="break-words">{step.notes || '—'}</dd>
                    </div>
                  </dl>
                </div>
                <button type="button" aria-label={`Remove itinerary step ${index + 1}`} onClick={() => setSteps((current) => current.filter((entry) => entry.id !== step.id))} className="interactive rounded-md px-1 text-neutral-600 hover:text-ink">
                  Remove
                </button>
              </li>
            ))}
          </ol>
        ) : <div aria-label="Empty route" className="min-h-12" />}
      </fieldset>
      </section>
    </div>
  );
}
