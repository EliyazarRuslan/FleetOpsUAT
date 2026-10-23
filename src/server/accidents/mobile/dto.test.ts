import { describe, expect, it } from 'vitest';
import { toMobileStatement } from './dto';
import type { ReportView } from '../reports';

const view: ReportView = {
  id: 'r1', caseId: 'a1', status: 'SIGNED', revision: 4,
  form: { driver: { name: 'Tan', nricMasked: 'S****567D' }, sketch: { url: '/uploads/accident-reports/r1/s.png' } } as ReportView['form'],
  signatures: { formSha256: 'f', entries: [
    { role: 'DRIVER', url: '/uploads/breakdown-photos/unlinked/mu/sig.png', sha256: 'a'.repeat(64), signedAt: '2026-10-23T01:00:00.000Z' },
    { role: 'WITNESS', name: 'Ahmad', mobileUserId: 'mu-1', signedAt: '2026-10-23T01:00:00.000Z' },
  ] },
  pdfUrl: '/uploads/accident-reports/a1/r1/x.pdf', signedAt: new Date('2026-10-23T01:00:00Z'), voidedAt: null, voidReason: null,
  createdByUserId: null, createdByMobileUserId: 'mu-1', createdAt: new Date(0), updatedAt: new Date(0),
};

describe('toMobileStatement', () => {
  it('never carries signature, sketch, pdf or attachment urls — only flags and handles', () => {
    const dto = toMobileStatement(view, { incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A' }, [
      { id: 'x1', kind: 'IC_DL', url: '/uploads/accident-reports/r1/mu/ic.jpg', linkUrl: null, fileName: 'ic.jpg', contentType: 'image/jpeg', createdAt: new Date(0) },
    ], 'mu-1');
    const json = JSON.stringify(dto);
    expect(json).not.toContain('/uploads/');
    expect(dto).toMatchObject({ hasPdf: true, hasSketch: true, mine: true, incidentNo: 'ACC-2026-00001' });
    expect(dto.signatures).toEqual([
      { role: 'DRIVER', name: null, signedAt: '2026-10-23T01:00:00.000Z' },
      { role: 'WITNESS', name: 'Ahmad', signedAt: '2026-10-23T01:00:00.000Z' },
    ]);
    expect(dto.attachments[0]).toEqual({ id: 'x1', kind: 'IC_DL', fileName: 'ic.jpg', contentType: 'image/jpeg', linkUrl: null, createdAt: new Date(0).toISOString() });
    expect(dto.form.driver?.nricMasked).toBe('S****567D');
  });
});
