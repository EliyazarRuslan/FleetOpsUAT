'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { accidentReportRoute } from '@/lib/mobile/routes';
import { startStatement } from '@/lib/accidents/mobile/sync';
import { useFleetPlates } from '../../recoveries/new/_components/useFleetPlates';
import { TextField } from './Fields';

/** Standalone statement: pick the plate from the fleet list (works offline from the cached list). */
export default function NewStatementForm() {
  const router = useRouter();
  const listId = useId();
  const { plates, lookup } = useFleetPlates();
  const [plate, setPlate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const normalized = normalizeVehiclePlate(plate);
  const known = normalized ? lookup(normalized) : undefined;
  const reason = !normalized ? 'Type the vehicle number.' : !known && plates.length > 0 ? 'That plate is not on the fleet list.' : '';

  async function start() {
    setBusy(true);
    setError('');
    try {
      const { ref } = await startStatement({ vehicleNo: normalized });
      router.push(accidentReportRoute(ref));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the statement.');
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="new-heading" className="card flex flex-col gap-3 p-4">
      <h2 id="new-heading" className="m-0 text-mobile-body font-semibold text-charcoal">New accident report</h2>
      <datalist id={listId}>
        {plates.slice(0, 2000).flatMap((p) => (p.vehicleNumber ? [<option key={p.vehicleNumber} value={p.vehicleNumber} />] : []))}
      </datalist>
      <div className="[&_input]:uppercase">
        <TextField label="Vehicle number" value={plate} onChange={setPlate} list={listId} autoComplete="off" hint={known?.vehicleModel || 'From the fleet list'} error={plate ? reason || error : error} />
      </div>
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy || Boolean(reason)}
        className="interactive min-h-12 rounded-md bg-[var(--color-primary)] px-4 text-mobile-body font-semibold text-charcoal disabled:opacity-50"
      >
        {busy ? 'Starting…' : 'Start the statement'}
      </button>
    </section>
  );
}
