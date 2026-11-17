// Readings (odometer + fuel / EV) for one condition section: where the
// prefill came from, when they are complete, and what the CHECK_IN
// comparison says. Pure — no React.
import { evReturnTargetPct, evShortfallPct } from '@/lib/damageBilling/evShortfall';
import { fmtDate, fmtTime } from '@/lib/format/date';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import type { EnergyKind } from '@/lib/vehicleCondition/types';
import { FUEL_LEVELS } from '@/lib/vehicleVouchers/types';

export interface Readings {
  odometerKm: number | null;
  energy: EnergyKind | null;
  fuelEighths: number | null;
  batteryPct: number | null;
}

export const EMPTY_READINGS: Readings = { odometerKm: null, energy: null, fuelEighths: null, batteryPct: null };

/** Latest dashboard reading from GET /prefill (server `PrefillReading`). */
export interface PrefillReading {
  checkpoint: 'START' | 'COLLECTED' | 'HANDOVER' | 'RETURN';
  odometer: number;
  energy: EnergyKind;
  fuelEighths: number | null;
  batteryPct: number | null;
  capturedAt: string;
}

export type ReadingSource =
  | { kind: 'saved' }
  | { kind: 'prefill'; reading: PrefillReading }
  /** The vehicle's last odometer on record (any job or voucher) — odometer only. */
  | { kind: 'last'; capturedAt: string }
  | { kind: 'none' };

const CHECKPOINT_PHRASE: Readonly<Record<PrefillReading['checkpoint'], string>> = {
  START: 'your Start reading',
  COLLECTED: 'the collected reading',
  HANDOVER: 'the handover reading',
  RETURN: 'the return reading',
};

/** "From your Start reading 09:12" / "From the handover reading" / "Enter now". */
export function sourceLine(source: ReadingSource): string {
  if (source.kind === 'saved') return 'Saved with this voucher';
  if (source.kind === 'none') return 'Enter now';
  if (source.kind === 'last') {
    const day = fmtDate(source.capturedAt);
    return day ? `Last recorded ${day} — check the dashboard` : 'Last recorded — check the dashboard';
  }
  const time = fmtTime(source.reading.capturedAt);
  const phrase = CHECKPOINT_PHRASE[source.reading.checkpoint];
  return time ? `From ${phrase} ${time}` : `From ${phrase}`;
}

export function readingsFromPrefill(r: PrefillReading): Readings {
  return {
    odometerKm: r.odometer,
    energy: r.energy,
    fuelEighths: r.energy === 'FUEL' ? r.fuelEighths : null,
    batteryPct: r.energy === 'EV' ? r.batteryPct : null,
  };
}

/** Switching energy clears the other gauge (the payload schema insists). */
export function withEnergy(r: Readings, energy: EnergyKind): Readings {
  if (r.energy === energy) return r;
  return { ...r, energy, fuelEighths: null, batteryPct: null };
}

export function readingsComplete(r: Readings): boolean {
  if (r.odometerKm === null) return false;
  if (r.energy === 'FUEL') return r.fuelEighths !== null;
  if (r.energy === 'EV') return r.batteryPct !== null;
  return false;
}

/** Odometer text → km (digits only, ≤ 2,000,000), or null when blank / invalid. */
export function parseOdometer(text: string): number | null {
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n <= 2_000_000 ? n : null;
}

export function parsePct(text: string): number | null {
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return null;
  return Math.min(100, Number(digits));
}

export type CompareTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface CompareLine {
  key: string;
  label: string;
  value: string;
  tone: CompareTone;
  detail?: string;
}

const eighths = (n: number) => `${n}/8`;

/** Closing sentence of the fuel-lower and EV-below-target notices — a notice, never a gate. */
export const SURCHARGE_NOTICE = '$25 + GST surcharge plus top-up applies.';

/** The EV surcharge notice, exactly when damage billing would charge (same rule as the engine). */
function evNotice(c: CompareResult, batteryPct: number | null): string | null {
  const given = batteryPct !== null && c.evDropPct !== null ? batteryPct + c.evDropPct : null;
  return evShortfallPct(given, batteryPct) > 0 ? `Battery below ${evReturnTargetPct(given)}%. ${SURCHARGE_NOTICE}` : null;
}

/** The CHECK_IN comparison as display lines with semantic tones. */
export function compareLines(c: CompareResult, energy: EnergyKind | null, batteryPct: number | null = null): CompareLine[] {
  const lines: CompareLine[] = [];
  if (c.odometerWentBackwards) {
    lines.push({ key: 'km', label: 'Km driven', value: 'Check odometer', tone: 'danger', detail: 'Lower than at check-out — re-read the dashboard.' });
  } else if (c.kmDriven !== null) {
    lines.push({ key: 'km', label: 'Km driven', value: `${c.kmDriven.toLocaleString('en-SG')} km`, tone: 'neutral' });
  }
  if (energy === 'FUEL' && c.fuelShortfallEighths !== null) {
    const short = c.fuelShortfallEighths;
    lines.push({
      key: 'fuel',
      label: 'Fuel',
      value: short > 0 ? `−${eighths(short)}` : short < 0 ? `+${eighths(-short)}` : 'Same',
      tone: short > 0 ? 'danger' : 'success',
      ...(short > 0 ? { detail: `Less fuel than at check-out. ${SURCHARGE_NOTICE}` } : {}),
    });
  }
  if (energy === 'EV') {
    const notice = evNotice(c, batteryPct);
    const drop = c.evDropPct;
    if (drop !== null) {
      lines.push({
        key: 'ev',
        label: 'Battery',
        value: drop > 0 ? `−${drop}%` : drop < 0 ? `+${-drop}%` : 'Same',
        tone: drop > 0 ? 'danger' : 'success',
        ...(notice ? { detail: notice } : {}),
      });
    } else if (notice && batteryPct !== null) {
      lines.push({ key: 'ev', label: 'Battery', value: `${batteryPct}%`, tone: 'danger', detail: notice });
    }
  }
  const { major, minor } = c.newMarks;
  lines.push({
    key: 'damage',
    label: 'New damage',
    value: major + minor === 0 ? 'None' : [major && `${major} Major`, minor && `${minor} Minor`].filter(Boolean).join(' · '),
    tone: major > 0 ? 'danger' : minor > 0 ? 'warning' : 'success',
  });
  return lines;
}

export const fuelLabel = (i: number): string => FUEL_LEVELS[i] ?? '';
