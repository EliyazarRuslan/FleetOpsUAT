// Test fixtures for the damage assessment tabs and drawer.
import type { AdjustedLine } from '@/lib/damageBilling/adjustments';
import type { AssessListPage, AssessmentView } from '../../_lib/assessment/types';

export const ASSESSMENT_ID = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
export const CONDITION_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
export const ROW_VERSION = '0x00000000000007D1';

const line = (over: Partial<AdjustedLine> & Pick<AdjustedLine, 'kind' | 'label' | 'lineKey'>): AdjustedLine => ({
  markIds: [], panelIds: [], quantity: 1, unitRate: null, amount: null, engineAmount: null,
  adjustReason: null, raised: false, approved: false, manual: false, ...over,
});

export const LINES: AdjustedLine[] = [
  line({ kind: 'SCRATCH', label: 'Scratch repair (1 panel)', lineKey: 'SCRATCH', markIds: ['m2'], panelIds: ['bonnet'], unitRate: 100, amount: 100, engineAmount: 100 }),
  line({ kind: 'DENT', label: 'Dent repair (1 panel)', lineKey: 'DENT', markIds: ['m1'], panelIds: ['front-door-l'], unitRate: 200, amount: 200, engineAmount: 200 }),
  line({ kind: 'FUEL', label: 'Fuel top-up (2/8 tank)', lineKey: 'FUEL', quantity: 2, unitRate: 15, amount: 30, engineAmount: 30 }),
  line({ kind: 'CLEANING', label: 'Cleaning', lineKey: 'CLEANING' }),
];

export const VIEW: AssessmentView = {
  id: ASSESSMENT_ID, ref: 'DMG-2026-00012', conditionId: CONDITION_ID, vehicleNumber: 'SNB4821K', agreementNo: 'CBVL2512002',
  customerName: 'Acme Logistics', priceTable: 'ASIAN', mileageAllowanceKm: null, status: 'DRAFT',
  subtotal: 330, gstRate: 0.09, gstAmount: 29.7, total: 359.7, needsManager: false, rowVersion: ROW_VERSION,
  options: { panelBeatingPanelIds: [], panelOverrides: {}, lineEdits: [], manualLines: [], removedLines: [], managerNote: null, stickerPanels: null },
  recomputed: {
    lines: LINES, removed: [], coarseMarkIds: ['m3'],
    totals: { subtotal: 330, gst: 29.7, total: 359.7, priceNeeded: true }, outOfDate: false,
  },
  editable: true,
  canSign: false,
  customerCode: 'C001', signedBy: null, signedByName: null, signedAt: null, pdfReady: false, sentTo: [], sentAt: null,
  chargeId: null, charge: null, outcomeNote: null, suggestedStatus: 'Pending Repair', confirmedStatus: null,
  workshopJobId: null, defaultRecipients: ['ops@acme.sg'], customerMissing: false, priceNeededManagerThreshold: 300,
  inputs: {
    diagramType: 'CAR',
    marks: [
      { id: 'm1', view: 'LEFT', zoneLabel: 'Front door (L)', damageType: 'DENT', severity: 'MAJOR', note: 'Fist-sized dent', x: 0.4, y: 0.5 },
      { id: 'm2', view: 'FRONT', zoneLabel: 'Bonnet', damageType: 'SCRATCH', severity: 'MINOR', note: '', x: 0.5, y: 0.3 },
      { id: 'm3', view: 'TOP', zoneLabel: 'Left side', damageType: 'SCRATCH', severity: 'MINOR', note: '', x: 0.2, y: 0.5 },
    ],
    readings: {
      out: { odometerKm: 51000, energy: 'FUEL', fuelEighths: 6, batteryPct: null },
      in: { odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null },
    },
    compareDetail: { kmDriven: 412, fuelShortfallEighths: 2, evDropPct: null },
    checklist: { cleanliness: 'DIRTY', missingItems: [], warningLights: false },
    vehicle: { priceTable: 'ASIAN', vanOrLorry: false, model: 'Toyota Corolla Altis' },
    photos: [
      { id: 'p1', markId: 'm1', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/a.jpg', takenAt: null },
      { id: 'p2', markId: null, kind: 'WALKAROUND', angle: 'FUEL_GAUGE', url: '/uploads/vehicle-condition/b.jpg', takenAt: null },
    ],
    capturedAt: '2026-10-20T03:00:00.000Z',
    lockedAt: '2026-10-20T03:10:00.000Z',
    checkOutAt: '2026-10-01T02:00:00.000Z',
  },
};

export const LIST: AssessListPage = {
  rows: [{
    conditionId: CONDITION_ID, voucherId: 42, plate: 'SNB4821K', agreementNo: 'CBVL2512002',
    capturedAt: '2026-10-20T03:00:00.000Z', lockedAt: '2026-10-20T03:10:00.000Z',
    newMarks: 3, fuelShortfallEighths: 2, evShortfallPct: null, dirty: true, missingItems: false, warningLights: false, assessment: null,
  }],
  total: 1, page: 1, pageSize: 50,
  counts: { toAssess: 3, needsManager: 1, open: 4 },
};
