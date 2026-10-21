// Test fixtures: a CHECK_OUT / CHECK_IN pair for the voucher PDF condition block.
import type { ConditionDetailDto, ConditionMarkDto, ConditionPhotoDto } from '@/server/vehicleCondition/rows';

export const OUT_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const IN_ID = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

export function mark(id: string, over: Partial<ConditionMarkDto> = {}): ConditionMarkDto {
  return {
    id, view: 'LEFT', x: 0.3, y: 0.5, zone: 'Front door (L)', damageType: 'SCRATCH', severity: 'MINOR',
    note: '', status: 'NEW', baselineMarkId: null, createdAt: '2026-10-20T06:00:00.000Z', ...over,
  };
}

export function photo(id: string, over: Partial<ConditionPhotoDto> = {}): ConditionPhotoDto {
  return {
    id, markId: null, kind: 'MARK', angle: null, url: `/uploads/vehicle-condition/c/mu-1/${id}.jpg`,
    originalUrl: `/uploads/vehicle-condition/c/mu-1/${id}.orig.jpg`, takenAt: null, gpsLat: null, gpsLng: null,
    createdAt: null, ...over,
  };
}

export function condition(over: Partial<ConditionDetailDto> = {}): ConditionDetailDto {
  return {
    id: OUT_ID, voucherId: 7, sectionKey: 'checkOut', role: 'CHECK_OUT', vehicleNumber: 'SNB4821K',
    chassisNo: null, agreementNo: 'AG-1', jobId: null, visitSeq: null, diagramType: 'CAR',
    odometerKm: 12345, energy: 'FUEL', fuelEighths: 6, batteryPct: null, cleanliness: 'CLEAN', remarks: '',
    gps: { status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: 12 },
    inspectorMobileUserId: 'mu-1', inspectorName: 'Ahmad Tan', capturedAt: '2026-10-20T06:05:00.000Z',
    baselineConditionId: null, lockedAt: null, createdAt: null, updatedAt: null, marks: [], photos: [], ...over,
  };
}

/** Check-out with 3 marks; check-in against it with pre-existing, resolved and new damage. */
export function conditionPair(): { out: ConditionDetailDto; inn: ConditionDetailDto } {
  const out = condition({
    marks: [
      mark('m-1', { view: 'LEFT', x: 0.25, y: 0.55, zone: 'Front door (L)', note: 'Light scuff near handle' }),
      mark('m-2', { view: 'FRONT', x: 0.5, y: 0.75, zone: 'Front bumper', damageType: 'CHIP' }),
      mark('m-3', { view: 'TOP', x: 0.5, y: 0.2, zone: 'Bonnet', damageType: 'DENT', severity: 'MAJOR', note: 'Hail dent' }),
    ],
    photos: [photo('p-1', { markId: 'm-3' }), photo('p-2', { kind: 'WALKAROUND', angle: 'front left' })],
  });
  const inn = condition({
    id: IN_ID, sectionKey: 'checkIn', role: 'CHECK_IN', odometerKm: 12480, fuelEighths: 4, baselineConditionId: OUT_ID,
    capturedAt: '2026-10-22T02:30:00.000Z', gps: { status: 'DENIED', lat: null, lng: null, accuracyM: null },
    marks: [
      mark('n-1', { status: 'PRE_EXISTING', baselineMarkId: 'm-1', view: 'LEFT', x: 0.25, y: 0.55, note: 'Light scuff near handle' }),
      mark('n-2', { status: 'RESOLVED', baselineMarkId: 'm-2', view: 'FRONT', x: 0.5, y: 0.75, damageType: 'CHIP', zone: 'Front bumper' }),
      mark('n-3', { status: 'PRE_EXISTING', baselineMarkId: 'm-3', view: 'TOP', x: 0.5, y: 0.2, damageType: 'DENT', severity: 'MAJOR', zone: 'Bonnet' }),
      mark('n-4', { view: 'RIGHT', x: 0.7, y: 0.45, zone: 'Rear door (R)', damageType: 'DENT', severity: 'MAJOR',
        note: 'Fresh dent on the rear door with paint cracked around the crease; customer says it happened in a car park.' }),
      mark('n-5', { view: 'REAR', x: 0.3, y: 0.7, zone: 'Rear bumper', damageType: 'SCRATCH' }),
    ],
    photos: [photo('q-5', { markId: 'n-5' }), photo('q-4', { markId: 'n-4' }), photo('q-4b', { markId: 'n-4' }), photo('q-d', { kind: 'DASHBOARD' })],
  });
  return { out, inn };
}
