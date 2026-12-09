'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import { bestTime, type FlightStatus } from '@/lib/flightStatus';
import { FLIGHT_NO_RE, normalizeFlightNo } from '@/lib/limousineTrip';
import type { NewJobRoute, RouteLocationType } from '../_lib/newJob';
import { etaText, routeDraftOf, routeOfDraft, type RouteDraft, type RouteLocationInput } from '../_lib/routeDraft';
import { fetchEnvelope, jsonInit, type ApiEnvelope } from '../_lib/limoFetch';

export interface AddressSuggestion {
  address: string;
  postal: string;
}

interface AddressSearchResponse {
  success: boolean;
  data: AddressSuggestion[];
}

export type AddressSearchField = 'postal' | 'street';

/**
 * The Route panel's data. Every change is handed to `onChange` from the event
 * that makes it (Create job reads it), not from an effect.
 */
export function useRouteDraft(initial: NewJobRoute | undefined, onChange: ((route: NewJobRoute) => void) | undefined) {
  const [draft, setDraft] = useState<RouteDraft>(() => routeDraftOf(initial));
  function update(patch: Partial<RouteDraft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    onChange?.(routeOfDraft(next));
  }
  return { draft, update };
}

const BLANK_LOCATION: RouteLocationInput = { locationType: 'Address', description: '', postal: '', street: '', airportName: '', flight: '', notes: '' };

function useAddressSearch(field: AddressSearchField | null, text: string) {
  const term = useDebounced(text.trim());
  const query = useQuery<AddressSearchResponse>({
    queryKey: ['limousine-route-address-search', term],
    queryFn: async () => {
      const response = await fetch(`/api/onemap/search?q=${encodeURIComponent(term)}`);
      if (!response.ok) throw new Error('Unable to search Singapore addresses');
      const result = await response.json() as AddressSearchResponse;
      if (!result.success) throw new Error('Unable to search Singapore addresses');
      return result;
    },
    enabled: field !== null && term.length >= 3,
  });
  const suggestions = query.data?.data ?? [];
  const showSuggestions = field !== null && term.length >= 3 && query.isSuccess && !query.isFetching && suggestions.length > 0;
  return { query, suggestions, showSuggestions };
}

function useFlightEta(flight: string, enabled: boolean) {
  const flightNo = normalizeFlightNo(flight);
  const debouncedFlightNo = useDebounced(flightNo, 600);
  const status = useQuery<FlightStatus>({
    queryKey: ['limousine-route-flight-status', debouncedFlightNo],
    queryFn: async () => {
      const result = await fetchEnvelope<ApiEnvelope<FlightStatus>>('/api/limousine/flight-status', 'Flight lookup failed', jsonInit('POST', { flight: debouncedFlightNo }));
      return result.data as FlightStatus;
    },
    enabled: enabled && FLIGHT_NO_RE.test(debouncedFlightNo),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const settled = flightNo === debouncedFlightNo;
  const current = settled && status.data?.flight === flightNo ? status.data : null;
  const arrival = current ? bestTime(current.arrival) : null;
  return {
    eta: arrival ? `${arrival.time} (${arrival.kind})` : '',
    etaText: etaText({ flightNo, settled, fetching: status.isFetching, arrival }),
    error: status.isError && settled ? status.error.message : null,
  };
}

/** The location being entered for the next step, its address search and flight ETA. */
export function useRouteLocation() {
  const [loc, setLoc] = useState<RouteLocationInput>(BLANK_LOCATION);
  const [searchText, setSearchText] = useState('');
  const [searchField, setSearchField] = useState<AddressSearchField | null>(null);
  const lastAutoFilledPostal = useRef('');
  const address = useAddressSearch(searchField, searchText);
  const flight = useFlightEta(loc.flight, loc.locationType === 'Airport');

  const exactPostalSuggestion = searchField === 'postal' && /^\d{6}$/.test(loc.postal)
    ? address.suggestions.find((suggestion) => suggestion.postal === loc.postal)
    : undefined;

  // An exact postal-code match fills the street address (once per postal code).
  useEffect(() => {
    if (!exactPostalSuggestion || lastAutoFilledPostal.current === loc.postal) return;
    lastAutoFilledPostal.current = loc.postal;
    setLoc((current) => ({ ...current, street: exactPostalSuggestion.address }));
  }, [exactPostalSuggestion, loc.postal]);

  const patch = (next: Partial<RouteLocationInput>) => setLoc((current) => ({ ...current, ...next }));

  function searchAddresses(field: AddressSearchField, value: string) {
    setSearchField(field);
    setSearchText(value.length <= 100 ? value : '');
  }

  function closeSearch() {
    setSearchField(null);
    setSearchText('');
  }

  return {
    loc,
    patch,
    searchField,
    address,
    flight,
    setLocationType(locationType: RouteLocationType) {
      patch({ locationType });
      closeSearch();
    },
    setPostal(value: string) {
      const next = value.replace(/\D/g, '').slice(0, 6);
      patch({ postal: next });
      lastAutoFilledPostal.current = '';
      searchAddresses('postal', next);
    },
    setStreet(value: string) {
      patch({ street: value });
      searchAddresses('street', value);
    },
    /** Blur: the list closes a moment later, so a click on a suggestion still lands. */
    leaveSearch(field: AddressSearchField) {
      setTimeout(() => setSearchField((current) => (current === field ? null : current)), 150);
    },
    chooseAddress(suggestion: AddressSuggestion) {
      patch({ postal: suggestion.postal, street: suggestion.address });
      closeSearch();
    },
    reset() {
      setLoc(BLANK_LOCATION);
      closeSearch();
      lastAutoFilledPostal.current = '';
    },
  };
}

export type RouteLocationForm = ReturnType<typeof useRouteLocation>;
