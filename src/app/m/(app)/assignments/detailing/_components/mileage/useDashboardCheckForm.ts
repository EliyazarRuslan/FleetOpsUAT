import { useState } from 'react';
import { parseMileage, validateCurrentMileage } from '@/lib/mileage';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { photoTakenAtFrom, type Energy, type ReadingInput } from '@/lib/vehicleReadings';
import { newReadingId, type MarkedReading } from '../../_lib/markedReading';

interface FormArgs {
  energy: Energy;
  prefill?: MarkedReading | null;
  floorKm: number | null;
  floorLabel?: string;
  busy: boolean;
  onSubmit: (check: { reading: ReadingInput; photo: PickedPhoto }) => void;
}

/** State + validation of the dashboard check sheet: mileage, fuel/battery, photo. */
export function useDashboardCheckForm(a: FormArgs) {
  const [input, setInput] = useState(() => a.prefill?.odometer.toString() ?? '');
  const [fuelEighths, setFuelEighths] = useState(a.prefill?.fuelEighths ?? null);
  const [batteryPct, setBatteryPct] = useState(a.prefill?.batteryPct ?? null);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [attempted, setAttempted] = useState(false);

  const km = parseMileage(input);
  const mileageError = validateCurrentMileage(input, a.floorKm, a.floorLabel);
  const mileageDone = km != null && !mileageError;
  const floorDigits = a.floorKm != null ? String(a.floorKm).length : 1;
  const showError = Boolean(mileageError) && (attempted || input.length >= floorDigits);
  const energy = a.prefill?.energy ?? a.energy;
  const isEv = energy === 'EV';
  const energyDone = isEv ? batteryPct != null : fuelEighths != null;
  const missing = [
    mileageDone ? null : 'mileage',
    energyDone ? null : isEv ? 'battery level' : 'fuel level',
    photo ? null : 'dashboard photo',
  ].filter((m): m is string => m != null);

  function submit() {
    setAttempted(true);
    if (missing.length > 0 || a.busy || km == null || !photo) return;
    a.onSubmit({
      reading: {
        odometer: km,
        energy,
        fuelEighths: isEv ? null : fuelEighths,
        batteryPct: isEv ? batteryPct : null,
        photoTakenAt: photoTakenAtFrom(photo.file.lastModified),
        clientReadingId: newReadingId(),
      },
      photo,
    });
  }

  return {
    input, setInput, km, mileageError, mileageDone, showError,
    isEv, fuelEighths, setFuelEighths, batteryPct, setBatteryPct, energyDone,
    photo, setPhoto, missing, attempted, submit,
  };
}
