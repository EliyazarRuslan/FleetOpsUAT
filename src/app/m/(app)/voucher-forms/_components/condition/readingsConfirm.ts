// "Confirm readings" survives a reload. The condition payload schema is
// strict (no confirmation field), so the confirmation lives on the phone next
// to the condition draft, per voucher section, and only counts while the
// readings are exactly the ones that were confirmed.
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { idbStorage } from '@/lib/offline/idbStorage';
import type { Readings } from './readingsModel';

export interface StoredConfirm {
  confirmedAt: string;
  readings: Readings;
}

const keyFor = (voucherId: string, sectionKey: string) => ownerScopedKey(`condition-confirm:${voucherId}:${sectionKey}`);

const same = (a: Readings, b: Readings) =>
  a.odometerKm === b.odometerKm && a.energy === b.energy && a.fuelEighths === b.fuelEighths && a.batteryPct === b.batteryPct;

/** True when the stored confirmation is for exactly these readings. */
export function confirmMatches(stored: StoredConfirm | null, readings: Readings): boolean {
  return stored !== null && same(stored.readings, readings);
}

/** Never throws — an unreadable record is just "not confirmed". */
export async function loadReadingsConfirm(voucherId: string, sectionKey: string): Promise<StoredConfirm | null> {
  try {
    const raw = await idbStorage.getItem(keyFor(voucherId, sectionKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredConfirm> | null;
    return parsed && typeof parsed.confirmedAt === 'string' && parsed.readings ? { confirmedAt: parsed.confirmedAt, readings: parsed.readings } : null;
  } catch (err) {
    console.error('[vehicle-condition] unreadable readings confirmation', err);
    return null;
  }
}

/** Store (or clear, with `null`) the section's confirmation. Never throws. */
export async function saveReadingsConfirm(voucherId: string, sectionKey: string, readings: Readings | null): Promise<void> {
  try {
    if (readings === null) await idbStorage.removeItem(keyFor(voucherId, sectionKey));
    else await idbStorage.setItem(keyFor(voucherId, sectionKey), JSON.stringify({ confirmedAt: new Date().toISOString(), readings }));
  } catch (err) {
    console.error('[vehicle-condition] could not keep the readings confirmation', err);
  }
}
