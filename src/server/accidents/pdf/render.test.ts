import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { sasSignSchema } from '@/lib/accidents/sasForm';
import { buildSasLayout } from './layout';
import { renderSasPdf } from './render';

const layout = (story = 'TP rear-ended us at the lights.') => buildSasLayout({
  form: sasSignSchema.parse({ ...fullForm(), sketch: { ...fullForm().sketch, circumstances: story } }),
  incidentNo: 'ACC-2026-00007', vehicleNo: 'SBA1234A', reportId: 'cabc123',
  signatures: { formSha256: 'f'.repeat(64), entries: [{ role: 'WITNESS', name: 'Ahmad', signedAt: '2026-10-23T01:00:00.000Z' }] },
  signedAt: new Date('2026-10-23T01:00:00Z'), attachmentCounts: {},
});

describe('renderSasPdf', () => {
  it('renders a multi-page statement with sketch, signature and photo images', async () => {
    const png = await sharp({ create: { width: 40, height: 20, channels: 4, background: '#fff' } }).png().toBuffer();
    const jpg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } }).jpeg().toBuffer();
    const bytes = await renderSasPdf(layout(), { sketch: png, signatures: [null, png, null], photos: [jpg, jpg, jpg] });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(doc.getTitle()).toBe('ACC-2026-00007 Singapore Accident Statement');
  });

  it('survives control characters, emoji and a very long story (past bug: control chars crashed a render)', async () => {
    const story = `Line one\u0000\u0007\u001b ${'🚗 crash '.repeat(400)}\r\nend`;
    const bytes = await renderSasPdf(layout(story), { sketch: Buffer.from('not an image'), signatures: [null, null, null], photos: [] });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(2);
  });
});
