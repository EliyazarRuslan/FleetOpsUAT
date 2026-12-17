'use client';

import type { InputHTMLAttributes } from 'react';
import { ROUTE_LOCATION_TYPES } from '../_lib/newJob';
import type { AddressSearchField, AddressSuggestion, RouteLocationForm } from './useRouteItinerary';
import { ROUTE_INPUT_CLASS as inputClass, ROUTE_LABEL_CLASS as labelClass, routeOptionClass } from './routeStyles';

function AddressSuggestions({ suggestions, onChoose }: { suggestions: AddressSuggestion[]; onChoose: (s: AddressSuggestion) => void }) {
  return (
    <ul role="listbox" aria-label="Address suggestions" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
      {suggestions.map((suggestion) => (
        <li key={`${suggestion.postal}-${suggestion.address}`}>
          <button type="button" role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => onChoose(suggestion)} className="interactive block w-full px-2 py-1.5 text-left !text-xs text-ink hover:bg-[var(--color-muted-bg)]">
            {suggestion.address}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SearchableAddressInput({ form, field, id, label, inputProps }: {
  form: RouteLocationForm;
  field: AddressSearchField;
  id: string;
  label: string;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
}) {
  const searching = form.searchField === field;
  return (
    <div className={`relative z-10 flex flex-col gap-1 ${searching ? 'z-30' : ''}`}>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input id={id} className={inputClass} {...inputProps} onBlur={() => form.leaveSearch(field)} />
      {form.address.showSuggestions && searching && <AddressSuggestions suggestions={form.address.suggestions} onChoose={form.chooseAddress} />}
    </div>
  );
}

function AddressFields({ form }: { form: RouteLocationForm }) {
  const { loc } = form;
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3">
      <div className="col-span-2 flex flex-col gap-1">
        <label htmlFor="lj-route-description" className={labelClass}>Location Description</label>
        <input id="lj-route-description" className={inputClass} maxLength={200} value={loc.description} onChange={(event) => form.patch({ description: event.target.value })} />
      </div>
      <SearchableAddressInput form={form} field="postal" id="lj-route-postal" label="ZIP/POS"
        inputProps={{ inputMode: 'numeric', maxLength: 6, autoComplete: 'postal-code', value: loc.postal, onChange: (event) => form.setPostal(event.target.value) }} />
      <SearchableAddressInput form={form} field="street" id="lj-route-street" label="Street Address"
        inputProps={{ maxLength: 500, autoComplete: 'street-address', value: loc.street, onChange: (event) => form.setStreet(event.target.value) }} />
    </div>
  );
}

function AirportFields({ form }: { form: RouteLocationForm }) {
  const { loc, flight } = form;
  return (
    <div className="grid min-w-0 grid-cols-3 gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-airport-name" className={labelClass}>Airport Name</label>
        <input id="lj-route-airport-name" className={inputClass} maxLength={200} autoComplete="off" value={loc.airportName} onChange={(event) => form.patch({ airportName: event.target.value })} />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-flight" className={labelClass}>Flight</label>
        <input id="lj-route-flight" className={inputClass} maxLength={20} autoComplete="off" value={loc.flight} onChange={(event) => form.patch({ flight: event.target.value.toUpperCase() })} />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="lj-route-eta" className={labelClass}>ETA</label>
        <output id="lj-route-eta" aria-live="polite" className={`${inputClass} flex min-w-0 items-center overflow-hidden text-ellipsis whitespace-nowrap`}>
          {flight.etaText}
        </output>
        {flight.error && <p role="alert" className="text-2xs text-[var(--status-danger-fg)]">{flight.error}</p>}
      </div>
    </div>
  );
}

/** Location Type (Address / Airport), its fields and the step's notes. */
export default function RouteLocationFields({ form }: { form: RouteLocationForm }) {
  const { loc } = form;
  return (
    <>
      <fieldset className="grid gap-1.5">
        <legend className={labelClass}>Location Type</legend>
        <div role="radiogroup" aria-label="Route information type" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
          {ROUTE_LOCATION_TYPES.map((option) => (
            <button key={option} type="button" role="radio" aria-checked={loc.locationType === option} onClick={() => form.setLocationType(option)}
              className={`dashboard-touch ${routeOptionClass(loc.locationType === option)}`}>
              {option}
            </button>
          ))}
        </div>
      </fieldset>
      {loc.locationType === 'Address' ? <AddressFields form={form} /> : <AirportFields form={form} />}
      <div className="flex flex-col gap-1">
        <label htmlFor="lj-route-notes" className={labelClass}>Notes (optional)</label>
        <input id="lj-route-notes" className={inputClass} maxLength={500} value={loc.notes} onChange={(event) => form.patch({ notes: event.target.value })} />
      </div>
    </>
  );
}
