import { describe, expect, it, vi } from 'vitest';
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn(), readUploadByAppUrl: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
import { buildSettlementLayout } from './pdfLayout';
import { isSettlementPdfUrl, loadEvidencePhotos, printable, readSettlementPdf, renderAndStoreSettlement } from './settlementPdf';

const ID = '33333333-3333-4333-8333-333333333333';
const URL_OK = `/uploads/damage-settlements/${ID}/0f8fad5b-d9cb-469f-a165-70867728950e.pdf`;

describe('settlement PDF storage', () => {
  it('only accepts server-issued urls inside the assessment folder', () => {
    expect(isSettlementPdfUrl(URL_OK, ID)).toBe(true);
    for (const bad of [
      URL_OK.replace(ID, '44444444-4444-4444-8444-444444444444'), '/uploads/accident-reports/x/y.pdf',
      `/uploads/damage-settlements/${ID}/../x.pdf`, `https://x${URL_OK}`, null,
    ]) expect(isSettlementPdfUrl(bad, ID)).toBe(false);
  });

  it('never reads a forged url', async () => {
    const read = vi.fn();
    expect(await readSettlementPdf(ID, '/uploads/other/x.pdf', { read })).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('stores under damage-settlements/<id>/<uuid>.pdf; a failing photo load is skipped', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = vi.fn(async (key: string, _bytes: Buffer, _plate: string) => `/uploads/${key}`);
    const url = await renderAndStoreSettlement(ID, {
      ref: 'DMG-2026-00001', vehicleNumber: 'SGX1A', model: null, agreementNo: null, customerName: null, customerCode: null,
      checkOutAt: null, checkInAt: null, diagramType: 'CAR', readings: { out: null, in: { odometerKm: 1, energy: 'FUEL', fuelEighths: 8, batteryPct: null } },
      marks: [], lines: [{ kind: 'CLEANING', label: 'Cleaning', markIds: [], panelIds: [], amount: 50 }],
      subtotal: 50, gstRate: 0.09, gstAmount: 4.5, total: 54.5,
      photos: [{ id: 'p', markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/x.jpg', takenAt: null }],
      signerName: 'A', signedAt: '2026-10-26T00:00:00Z',
    }, { store, loadPhoto: vi.fn(async () => { throw new Error('gone'); }), read: vi.fn() });
    expect(isSettlementPdfUrl(url, ID)).toBe(true);
    expect(store.mock.calls[0][2]).toBe('SGX1A');
  });
});

describe('M5 #8: evidence photos', () => {
  const photo = (id: string, markId: string | null) => ({ id, markId, kind: markId ? 'MARK' : 'WALKAROUND', angle: markId ? null : 'FRONT', url: `/uploads/x/${id}.jpg`, takenAt: null });

  it('drops photos that fail to load and renumbers, so line refs match the printed photos', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [photo('p1', 'm1'), photo('p2', 'm1'), photo('p3', 'm2'), photo('p4', null)];
    const loaded = await loadEvidencePhotos(photos, async (url) => {
      if (url.includes('p1')) throw new Error('gone');
      return url.includes('p2') ? null : Buffer.from('jpg');
    });
    expect(loaded.photos.map((p) => p.id)).toEqual(['p3', 'p4']);
    expect(loaded.bytes).toHaveLength(2);
    const l = buildSettlementLayout({
      ref: 'DMG-2026-00001', vehicleNumber: 'SGX1A', model: null, agreementNo: null, customerName: null, customerCode: null,
      checkOutAt: null, checkInAt: null, diagramType: 'CAR', readings: { out: null, in: { odometerKm: 1, energy: 'FUEL', fuelEighths: 8, batteryPct: null } },
      marks: [{ id: 'm1', zoneLabel: 'Bonnet', damageType: 'SCRATCH' }, { id: 'm2', zoneLabel: 'Roof', damageType: 'DENT' }],
      lines: [{ kind: 'DENT', label: 'Dent repair (1 panel)', markIds: ['m2'], panelIds: ['roof'], amount: 200 }],
      subtotal: 200, gstRate: 0.09, gstAmount: 18, total: 218, photos: loaded.photos, signerName: 'A', signedAt: '2026-10-26T00:00:00Z',
    });
    expect(l.photos.map((p) => p.caption)).toEqual(['Photo 1 · Mark 2 · Roof · dent', 'Photo 2 · Walk-around · Front']);
    expect(l.groups[0].items[0].notes.at(-1)).toBe('Mark 2 · Photo 1');
  });

  it('a photo sharp cannot shrink is skipped (never embedded at full size)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await printable(Buffer.from('not an image'))).toBeNull();
    expect(await printable(null)).toBeNull();
  });
});
