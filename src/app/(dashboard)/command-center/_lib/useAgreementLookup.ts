'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import type { AgreementFields, AgreementLookup } from '@/lib/agreementStatus';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';

const unreachable = { kind: 'unavailable', reason: 'unreachable' } as const;

async function check(plate: string, fresh: boolean, signal: AbortSignal): Promise<AgreementLookup> {
  const query = new URLSearchParams({ plate, ...(fresh ? { fresh: '1' } : {}) });
  const res = await fetch(`/api/detailing/agreement-lookup?${query}`, { signal });
  if (!res.ok) throw new Error('Lookup failed');
  return (await res.json()).data;
}

function usePlateMatch(plate: string, accept: (match: AgreementLookup) => void) {
  const session = useId();
  const [request, setRequest] = useState({ plate, id: 0, fresh: false });
  // Returning to the same plate still needs a new answer and a full debounce.
  if (request.plate !== plate) setRequest({ plate, id: request.id + 1, fresh: false });
  const key = `${request.id}:${plate}`;
  const settled = useDebounced(key, 200, '');
  // Use the field as it is when the answer arrives, including edits made in flight.
  const current = useRef<{ key: string; accept: typeof accept } | null>(null);
  useLayoutEffect(() => {
    current.current = { key, accept };
    return () => { current.current = null; };
  }, [key, accept]);
  const { data: match } = useQuery({
    queryKey: ['agreement-lookup', session, key],
    enabled: !!plate && (request.fresh || settled === key),
    queryFn: async ({ signal }) => {
      const answer = await check(plate, request.fresh, signal).catch(() => unreachable);
      if (!signal.aborted && current.current?.key === key) current.current.accept(answer);
      return answer;
    },
    retry: false,
    networkMode: 'always',
    staleTime: 'static',
    gcTime: 0,
  });
  const retry = () => setRequest(prev => ({ plate, id: prev.id + 1, fresh: true }));
  return { match, retry };
}

export function useAgreementLookup(raw: string, value: string, set: (v: string) => void, saved?: Partial<AgreementFields>) {
  const plate = normalizeVehiclePlate(raw);
  const [typedAt, setTypedAt] = useState<string>();
  const automatic = useRef(saved?.agreementSource === 'MAXIMO');
  // Someone cleared this job's agreement on purpose. Offer Maximo's number for that plate, do not fill it.
  const keptBlankFor = useRef(saved?.agreementSource === 'MANUAL' && !saved.agreementNo ? plate : null);
  const { match, retry } = usePlateMatch(plate, match => {
    if (match.kind === 'found' && match.live && !value && typedAt === undefined && keptBlankFor.current !== plate) {
      automatic.current = true;
      set(match.agreementNo);
    }
  });

  function changePlate(next: string) {
    if (normalizeVehiclePlate(next) === plate) return;
    if (value && automatic.current) set('');
    else if (value) setTypedAt(typedAt ?? plate);
    else setTypedAt(undefined);
  }

  return {
    plate, value, match, changePlate,
    status: match?.kind === 'found' && value === match.agreementNo ? match.status
      : value && value === saved?.agreementNo ? saved.agreementStatus : null,
    changedPlate: typedAt !== undefined && typedAt !== plate,
    type: (v: string) => { automatic.current = false; setTypedAt(plate); set(v.replace(/\s/g, '').toUpperCase()); },
    useMatch: () => { if (match?.kind === 'found') { automatic.current = true; setTypedAt(undefined); set(match.agreementNo); } },
    retry,
  };
}
