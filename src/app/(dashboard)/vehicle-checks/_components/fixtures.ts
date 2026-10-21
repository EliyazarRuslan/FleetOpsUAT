// Test + screenshot fixtures for the Vehicle checks page.
import type { VehicleCheckDetail, VehicleCheckRow, VehicleChecksPage } from '../_lib/types';

export const CHECK_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
export const BASELINE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

export const ROW: VehicleCheckRow = {
  conditionId: CHECK_ID, voucherId: 42, voucherType: 'ccr-st-rental-commercial', sectionKey: 'close', role: 'CHECK_IN',
  plate: 'SNB4821K', agreementNo: 'CBVL2512002', capturedAt: '2026-10-20T03:00:00.000Z', inspector: 'Ravi Kumar',
  locked: true, newMarks: { minor: 2, major: 1 }, preExisting: 3, resolved: 0, fuelShortfallEighths: 2, kmDriven: 412,
  sentAt: '2026-10-20T03:20:00.000Z',
};

export const PAGE: VehicleChecksPage = {
  rows: [
    ROW,
    { ...ROW, conditionId: BASELINE_ID, role: 'CHECK_OUT', sectionKey: 'open', capturedAt: '2026-10-13T01:10:00.000Z',
      newMarks: { minor: 3, major: 0 }, preExisting: 0, fuelShortfallEighths: null, kmDriven: null, sentAt: null },
  ],
  total: 2, page: 1, pageSize: 50,
};

export const DETAIL: VehicleCheckDetail = {
  condition: {
    id: CHECK_ID, voucherId: 42, sectionKey: 'close', role: 'CHECK_IN', vehicleNumber: 'SNB4821K', agreementNo: 'CBVL2512002',
    diagramType: 'VAN', cleanliness: 'ACCEPTABLE', remarks: 'Returned with sand in the cargo area.',
    gps: { status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: 12 }, inspectorName: 'Ravi Kumar',
    capturedAt: '2026-10-20T03:00:00.000Z', lockedAt: '2026-10-20T03:10:00.000Z',
    odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null,
  },
  marks: [
    { id: 'm1', view: 'LEFT', x: 0.42, y: 0.6, zone: 'Cab door (L)', damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'PRE_EXISTING' },
    { id: 'm2', view: 'LEFT', x: 0.7, y: 0.45, zone: 'Cargo panel (L)', damageType: 'DENT', severity: 'MAJOR', note: 'Fist-sized dent', status: 'NEW' },
    { id: 'm3', view: 'FRONT', x: 0.5, y: 0.72, zone: 'Front bumper', damageType: 'CHIP', severity: 'MINOR', note: '', status: 'NEW' },
  ],
  photos: [
    { id: 'p1', markId: 'm2', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/a.jpg', originalHref: '/api/vehicle-checks/photos/p1/original', takenAt: null },
    { id: 'p2', markId: null, kind: 'WALKAROUND', angle: 'front', url: '/uploads/vehicle-condition/b.jpg', originalHref: null, takenAt: null },
  ],
  readings: { odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null },
  baseline: { id: BASELINE_ID, role: 'CHECK_OUT', lockedAt: '2026-10-13T01:20:00.000Z', odometerKm: 51000, energy: 'FUEL', fuelEighths: 6, batteryPct: null },
  compare: { newMarks: { minor: 1, major: 1 }, preExisting: 1, resolved: 0, kmDriven: 412, odometerWentBackwards: false, fuelShortfallEighths: 2, evDropPct: null },
  voucher: {
    id: 42, voucherNo: 'VF-000042', voucherType: 'ccr-st-rental-commercial', status: 'SIGNED',
    signatures: [
      { slotKey: 'close-hirer', name: 'Tan Ah Kow', signedAt: '2026-10-20T03:05:00.000Z' },
      { slotKey: 'close-ccr', name: 'Ravi Kumar', signedAt: '2026-10-20T03:06:00.000Z' },
    ],
    pdfUrl: '/uploads/voucher-forms/42/0f8fad5b-d9cb-469f-a165-70867728950e.pdf',
    sentAt: '2026-10-20T03:20:00.000Z', sentTo: 'ops@acme.com',
  },
};
