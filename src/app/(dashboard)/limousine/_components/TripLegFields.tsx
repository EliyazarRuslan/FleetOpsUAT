'use client';

import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import type { FlightStatus } from '@/lib/flightStatus';
import {
  FLIGHT_NO_RE, formatAirportDetail, isAirportDetailReady, LOCATION_TYPE_LABEL, LOCATION_TYPES,
  normalizeFlightNo, TERMINAL_MAX, TRIP_DETAIL_MAX, TRIP_LEG_LABEL,
  type LocationType, type TripLeg,
} from '@/lib/limousineTrip';
import FlightStatusCard, { terminalLabel } from './FlightStatusCard';

/** One editable stop in the New Job form — `id` is a stable React key.
 *  Airport stops use the three structured fields; others use `detail`. */
export interface TripStopDraft {
  id: string;
  locationType: LocationType | '';
  detail: string;
  airportCode: string;
  terminal: string;
  flightNo: string;
}

/** Random, not a module counter: Fast Refresh re-runs this module and would
 *  reset a counter while form state keeps the old ids — a new stop then shares
 *  an id with an existing one and every edit lands in both. */
export function newStopDraft(): TripStopDraft {
  const id = `stop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return { id, locationType: '', detail: '', airportCode: '', terminal: '', flightNo: '' };
}

/** The stop's detail text once complete, else null ("SIN · T3 · SQ321" for airports). */
export function stopDetail(s: TripStopDraft): string | null {
  if (s.locationType === 'AIRPORT') return isAirportDetailReady(s) ? formatAirportDetail(s) : null;
  if (s.locationType === 'NON_AIRPORT') return s.detail.trim() || null;
  return null;
}

/** Changi terminals — suggestions only; any short terminal code is accepted. */
const TERMINAL_SUGGESTIONS = ['T1', 'T2', 'T3', 'T4'];

type StopPatch = Partial<Omit<TripStopDraft, 'id' | 'locationType'>> & { locationType?: LocationType };

interface TripLegFieldsProps {
  leg: TripLeg;
  stop: TripStopDraft;
  /** 1-based position, shown only when the leg type has several stops. */
  index?: number;
  onChange: (patch: StopPatch) => void;
  /** + : add another stop of this leg type (omitted at the cap). */
  onAdd?: () => void;
  /** − : remove this stop (omitted when it is the only one). */
  onRemove?: () => void;
}

const ICON_BTN = 'interactive inline-flex size-6 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal';

/** One trip stop (Pickup or Dropoff): Airport XOR Non-airport, then the detail. */
export default function TripLegFields({ leg, stop, index, onChange, onAdd, onRemove }: TripLegFieldsProps) {
  const legLabel = `${TRIP_LEG_LABEL[leg]}${index ? ` ${index}` : ''}`;
  const groupId = `lj-${stop.id}-location`;
  const { locationType } = stop;
  const isAirport = locationType === 'AIRPORT';

  const flightNo = normalizeFlightNo(stop.flightNo);
  const flight = useQuery<FlightStatus>({
    queryKey: ['limousine-flight-status', flightNo],
    queryFn: async () => {
      const res = await fetch(`/api/limousine/flight-status?flight=${encodeURIComponent(flightNo)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Flight lookup failed');
      return json.data;
    },
    enabled: false, // only on "Track" — the free plan has a monthly quota
    staleTime: 5 * 60_000,
    retry: false,
  });
  const tracked = flight.data && flight.data.flight === flightNo ? flight.data : null;
  // The terminal at THIS stop's airport: arrival end for a pickup, departure for a dropoff.
  const trackedEnd = tracked ? (leg === 'PICKUP' ? tracked.arrival : tracked.departure) : null;
  const suggestedTerminal = terminalLabel(trackedEnd?.terminal ?? null);
  const offerTerminal = suggestedTerminal && suggestedTerminal !== stop.terminal.trim().toUpperCase();

  return (
    // min-w-0: a fieldset defaults to min-inline-size: min-content, which lets it overflow its card.
    <fieldset className="relative grid min-w-0 gap-3 rounded-lg border border-[var(--color-warm-border)] bg-white p-3 pr-16 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
      {(onAdd || onRemove) && (
        <div className="absolute right-2 top-2 flex gap-1">
          {onRemove && (
            <button type="button" onClick={onRemove} className={ICON_BTN} aria-label={`Remove ${legLabel}`} title={`Remove ${legLabel}`}>
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                <path strokeLinecap="round" d="M5 12h14" />
              </svg>
            </button>
          )}
          {onAdd && (
            <button type="button" onClick={onAdd} className={ICON_BTN} aria-label={`Add another ${TRIP_LEG_LABEL[leg].toLowerCase()}`} title={`Add another ${TRIP_LEG_LABEL[leg].toLowerCase()}`}>
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span id={groupId} className="label-th">
          {legLabel}
          <span className="ml-1 text-[var(--color-danger)]">*</span>
        </span>
        {/* Mutually exclusive — a radiogroup, one location type per stop. */}
        <div role="radiogroup" aria-labelledby={groupId} aria-required="true" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
          {LOCATION_TYPES.map((opt, i) => {
            const selected = locationType === opt;
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                // Airport defaults to Changi — most limo airport runs are SIN.
                onClick={() => onChange({ locationType: opt, ...(opt === 'AIRPORT' && !stop.airportCode ? { airportCode: 'SIN' } : {}) })}
                className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${selected ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
              >
                {LOCATION_TYPE_LABEL[opt]}
              </button>
            );
          })}
        </div>
      </div>

      {isAirport ? (
        <div className="min-w-0 space-y-2">
          {/* Single-line labels keep the inputs on one baseline; the row wraps instead of overflowing. */}
          <div className="flex flex-wrap items-start gap-3 [&_label]:whitespace-nowrap">
            <Input
              id={`lj-${stop.id}-airport`}
              className="w-32"
              label="Airport code"
              required
              maxLength={3}
              autoComplete="off"
              value={stop.airportCode}
              onChange={(e) => onChange({ airportCode: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
              placeholder="SIN"
              error={stop.airportCode && stop.airportCode.length !== 3 ? '3 letters' : undefined}
            />
            <Input
              id={`lj-${stop.id}-terminal`}
              className="w-24"
              label="Terminal"
              required
              maxLength={TERMINAL_MAX}
              autoComplete="off"
              list={`lj-${stop.id}-terminal-options`}
              value={stop.terminal}
              onChange={(e) => onChange({ terminal: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })}
              placeholder="T3"
            />
            <div className="flex min-w-0 flex-1 basis-56 items-end gap-2">
              <Input
                id={`lj-${stop.id}-flight`}
                className="min-w-0 flex-1"
                label="Flight number"
                required
                maxLength={8}
                autoComplete="off"
                value={stop.flightNo}
                onChange={(e) => onChange({ flightNo: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                placeholder="SQ321"
                error={stop.flightNo && !FLIGHT_NO_RE.test(flightNo) ? 'e.g. SQ321' : undefined}
              />
              <Button
                type="button"
                variant="command"
                disabled={!FLIGHT_NO_RE.test(flightNo)}
                loading={flight.isFetching}
                onClick={() => void flight.refetch()}
                title="Look up live timing for this flight"
              >
                Track
              </Button>
            </div>
          </div>
          <datalist id={`lj-${stop.id}-terminal-options`}>
            {TERMINAL_SUGGESTIONS.map((t) => <option key={t} value={t} />)}
          </datalist>
          {flight.isError && <p className="text-xs text-[var(--color-danger)]">{flight.error.message}</p>}
          {tracked && (
            <>
              <FlightStatusCard data={tracked} leg={leg} />
              {offerTerminal && (
                <button type="button" onClick={() => onChange({ terminal: suggestedTerminal })} className="interactive text-xs font-semibold text-charcoal underline underline-offset-2">
                  Use terminal {suggestedTerminal} from flight data
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <Input
          id={`lj-${stop.id}-detail`}
          label={`${legLabel} ${locationType ? 'non-airport' : 'location'} detail`}
          required
          disabled={!locationType}
          maxLength={TRIP_DETAIL_MAX}
          value={stop.detail}
          onChange={(e) => onChange({ detail: e.target.value })}
          placeholder={!locationType ? 'Choose Airport or Non-airport first' : 'Address or landmark (e.g. 10 Bayfront Ave, MBS lobby)'}
        />
      )}
    </fieldset>
  );
}
