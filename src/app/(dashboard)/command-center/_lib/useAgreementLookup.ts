'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AgreementFields, AgreementLookup } from '@/lib/agreementStatus';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';

type Answer = { plate: string; attempt: number; match: AgreementLookup };

async function check(plate: string, fresh: boolean, signal: AbortSignal): Promise<AgreementLookup> {
  const query = new URLSearchParams({ plate, ...(fresh ? { fresh: '1' } : {}) });
  const res = await fetch(`/api/detailing/agreement-lookup?${query}`, { signal });
  if (!res.ok) throw new Error('Lookup failed');
  return (await res.json()).data;
}

export function useAgreementLookup(raw: string, value: string, set: (v: string) => void, saved?: Partial<AgreementFields>) {
  const plate = normalizeVehiclePlate(raw);
  const [answer, setAnswer] = useState<Answer>();
  const [retry, setRetry] = useState({ plate: '', attempt: 0 });
  const [typedAt, setTypedAt] = useState<string>();
  const attempt = retry.plate === plate ? retry.attempt : 0;
  const sequence = useRef(0);
  const automatic = useRef(saved?.agreementSource === 'MAXIMO');
  // Someone cleared this job's agreement on purpose. Offer Maximo's number for that plate, do not fill it.
  const keptBlankFor = useRef(saved?.agreementSource === 'MANUAL' && !saved.agreementNo ? plate : null);
  const accept = useEffectEvent((match: AgreementLookup) => {
    setAnswer({ plate, attempt, match });
    if (match.kind === 'found' && match.live && !value && typedAt === undefined && keptBlankFor.current !== plate) {
      automatic.current = true;
      set(match.agreementNo);
    }
  });

  useEffect(() => {
    if (!plate) return;
    const controller = new AbortController();
    const token = ++sequence.current;
    const finish = (match: AgreementLookup) => {
      if (!controller.signal.aborted && sequence.current === token) accept(match);
    };
    const timer = setTimeout(() => {
      check(plate, !!attempt, controller.signal).then(finish)
        .catch(() => finish({ kind: 'unavailable', reason: 'unreachable' }));
    }, attempt ? 0 : 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [plate, attempt]);

  const match = answer?.plate === plate && answer.attempt === attempt ? answer.match : undefined;
  function changePlate(next: string) {
    if (normalizeVehiclePlate(next) === plate) return;
    sequence.current++;
    setAnswer(undefined);
    setRetry({ plate: '', attempt: 0 });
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
    retry: () => setRetry({ plate, attempt: attempt + 1 }),
  };
}
