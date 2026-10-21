import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(), readConditionDetail: vi.fn(), voucherRows: [] as Record<string, unknown>[],
  calls: [] as string[],
}));
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('./rows', async (orig) => ({ ...(await orig<typeof import('./rows')>()), readConditionDetail: m.readConditionDetail }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const r = { input() { return r; }, query: async (q: string) => { m.calls.push(q); return { recordset: m.voucherRows }; } };
      return r;
    },
  }),
  sql: { Int: 'Int', NVarChar: () => 'NVarChar' },
}));

import { getVehicleCheckDetail, parseSignatures } from './staffDetail';

const mark = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id, view: 'LEFT', x: 0.5, y: 0.5, zone: 'Front door (L)', damageType: 'SCRATCH', severity: 'MINOR', note: '',
  status, baselineMarkId: null, createdAt: null, ...over,
});
const cond = (over: Record<string, unknown> = {}) => ({
  id: 'c-in', voucherId: 42, sectionKey: 'close', role: 'CHECK_IN', vehicleNumber: 'SNB4821K', chassisNo: null,
  agreementNo: 'AG-1', jobId: 'job-1', visitSeq: 1, diagramType: 'VAN', odometerKm: 51412, energy: 'FUEL',
  fuelEighths: 4, batteryPct: null, cleanliness: null, remarks: '', gps: { status: 'OK', lat: 1.3, lng: 103.8, accuracyM: 10 },
  inspectorMobileUserId: 'mu-1', inspectorName: 'Ravi', capturedAt: '2026-10-20T03:00:00.000Z', baselineConditionId: 'c-out',
  lockedAt: null, createdAt: null, updatedAt: null, marks: [], photos: [], ...over,
});
const PDF = '/uploads/voucher-forms/42/0f8fad5b-d9cb-469f-a165-70867728950e.pdf';

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.hasSchema.mockResolvedValue(true);
  m.voucherRows = [{
    id: 42, voucher_type: 'ccr-st-rental-commercial', status: 'SIGNED', pdf_url: PDF, sent_at: null,
    signatures: JSON.stringify([{ slotKey: 'close-hirer', name: 'Tan', url: '/api/uploads/sig.png', signedAt: '2026-10-20T03:05:00Z' }]),
  }];
  m.readConditionDetail.mockImplementation(async (_e: unknown, id: string) => (id === 'c-out'
    ? cond({ id: 'c-out', role: 'CHECK_OUT', odometerKm: 51000, fuelEighths: 6, baselineConditionId: null,
      marks: [mark('b1', 'NEW'), mark('b2', 'RESOLVED', { x: 0.1 })], photos: [{ id: 'bp', url: '/uploads/x.jpg' }] })
    : id === 'c-in'
      ? cond({
        marks: [mark('m1', 'PRE_EXISTING', { baselineMarkId: 'b1' }), mark('m2', 'NEW', { severity: 'MAJOR', x: 0.9 })],
        photos: [
          { id: 'p1', markId: 'm2', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/a.jpg', originalUrl: '/uploads/vehicle-condition/a.orig.jpg', takenAt: null, gpsLat: null, gpsLng: null, createdAt: null },
          { id: 'p2', markId: null, kind: 'WALKAROUND', angle: 'front', url: 'javascript:alert(1)', originalUrl: null, takenAt: null, gpsLat: null, gpsLng: null, createdAt: null },
        ],
      })
      : null));
});

describe('getVehicleCheckDetail', () => {
  it('assembles condition, photos, baseline, compare and voucher in fixed reads', async () => {
    const d = (await getVehicleCheckDetail('c-in'))!;
    expect(d.condition).not.toHaveProperty('inspectorMobileUserId');
    expect(d.condition.inspectorName).toBe('Ravi');
    expect(d.marks.map((x) => x.id)).toEqual(['m1', 'm2']);
    expect(d.photos).toEqual([expect.objectContaining({
      id: 'p1', url: '/uploads/vehicle-condition/a.jpg', originalHref: '/api/vehicle-checks/photos/p1/original',
    })]);
    expect(JSON.stringify(d)).not.toContain('a.orig.jpg');
    expect(d.readings).toEqual({ odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null });
    expect(d.baseline?.id).toBe('c-out');
    expect(d.baseline?.marks.map((x) => x.id)).toEqual(['b1']);
    expect(d.compare).toMatchObject({ newMarks: { minor: 0, major: 1 }, preExisting: 1, kmDriven: 412, fuelShortfallEighths: 2 });
    expect(d.voucher).toEqual({
      id: 42, voucherNo: 'VF-000042', voucherType: 'ccr-st-rental-commercial', status: 'SIGNED',
      signatures: [{ slotKey: 'close-hirer', name: 'Tan', signedAt: '2026-10-20T03:05:00.000Z' }], pdfUrl: PDF, sentAt: null, sentTo: null,
    });
    expect(JSON.stringify(d.voucher)).not.toContain('sig.png');
    expect(m.readConditionDetail).toHaveBeenCalledTimes(2);
    expect(m.calls).toHaveLength(1);
  });

  it('no baseline → compare against nothing', async () => {
    m.readConditionDetail.mockResolvedValueOnce(cond({ baselineConditionId: null, marks: [mark('m1', 'NEW')] }));
    const d = (await getVehicleCheckDetail('c-in'))!;
    expect(d.baseline).toBeNull();
    expect(d.compare.newMarks).toEqual({ minor: 1, major: 0 });
    expect(m.readConditionDetail).toHaveBeenCalledTimes(1);
  });

  it('drops a pdf url that is not the server-issued shape', async () => {
    m.voucherRows = [{ ...m.voucherRows[0], pdf_url: '/uploads/voucher-forms/43/0f8fad5b-d9cb-469f-a165-70867728950e.pdf' }];
    expect((await getVehicleCheckDetail('c-in'))!.voucher?.pdfUrl).toBeNull();
  });

  it('null when missing or before the schema exists', async () => {
    expect(await getVehicleCheckDetail('nope')).toBeNull();
    m.hasSchema.mockResolvedValueOnce(false);
    expect(await getVehicleCheckDetail('c-in')).toBeNull();
  });
});

describe('parseSignatures', () => {
  it('keeps slot, name and time only; tolerates junk', () => {
    expect(parseSignatures('not json')).toEqual([]);
    expect(parseSignatures('{"a":1}')).toEqual([]);
    expect(parseSignatures(JSON.stringify([null, { name: 'x' }, { slotKey: 's', name: 5, url: '/x', signedAt: 'bad' }])))
      .toEqual([{ slotKey: 's', name: '', signedAt: null }]);
  });
});
