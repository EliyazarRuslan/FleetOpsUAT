import { describe, expect, it, vi } from 'vitest';
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn(), readUploadByAppUrl: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
import { isSettlementPdfUrl, readSettlementPdf, renderAndStoreSettlement } from './settlementPdf';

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
