import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ served: vi.fn(), mapped: vi.fn() }));
vi.mock('@/server/sharepoint/serve', () => ({
  resolveServedBytes: m.served,
  responseHeadersFor: (type: string, len: number) => ({ 'Content-Type': type, 'Content-Length': String(len) }),
}));
vi.mock('@/server/sharepoint/mapping', () => ({ findSharePointByAppUrl: m.mapped }));
vi.mock('@/server/media/rangeServe', () => ({ streamLocalFile: vi.fn(), streamSharePointFile: vi.fn() }));

import { GET } from './route';

const get = (segments: string[]) =>
  GET(new NextRequest(`http://x/api/media/${segments.join('/')}`), { params: Promise.resolve({ path: segments }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.served.mockResolvedValue({ buffer: Buffer.from([1, 2, 3]), contentType: 'image/jpeg' });
});

describe('GET /api/media/[...path] — condition originals', () => {
  it.each([
    ['vehicle-condition', 'c1', 'mu-1', '6f1c2a4e.orig.jpg'],
    ['vehicle-condition', 'c1', 'mu-1', 'x.orig.heic'],
    ['breakdown-photos', 'unlinked', 'a.ORIG.PNG'],
  ])('404s an original without reading it: %s/…', async (...segments) => {
    const res = await get(segments);
    expect(res.status).toBe(404);
    expect(m.served).not.toHaveBeenCalled();
  });

  it('still serves the stamped copy', async () => {
    const res = await get(['vehicle-condition', 'c1', 'mu-1', '6f1c2a4e.jpg']);
    expect(res.status).toBe(200);
    expect(m.served).toHaveBeenCalledWith({ appUrl: '/uploads/vehicle-condition/c1/mu-1/6f1c2a4e.jpg' });
  });

  it('does not treat a name merely containing "orig" as an original', async () => {
    expect((await get(['photos', 'original-car.jpg'])).status).toBe(200);
  });
});

describe('GET /api/media/[...path] — accident statement files', () => {
  it.each([
    ['accident-reports', 'a1', 'r1', '0f8fad5b.pdf'],
    ['accident-reports', 'r1', 'mu-1', 'ic.jpg'],
    ['Accident-Reports', 'r1', 'mu-1', 'sketch.png'],
    ['%61ccident-reports', 'r1', 'mu-1', 'ic.jpg'],
    ['ACCIDENT%2DREPORTS', 'r1', 'x.pdf'],
  ])('404s without reading the file: %s/…', async (...segments) => {
    const res = await get(segments);
    expect(res.status).toBe(404);
    expect(m.served).not.toHaveBeenCalled();
    expect(m.mapped).not.toHaveBeenCalled();
  });
});

describe('GET /api/media/[...path] — damage settlement PDFs', () => {
  it.each([
    ['damage-settlements', 'a1', '0f8fad5b.pdf'],
    ['Damage-Settlements', 'a1', 'x.pdf'],
    ['%64amage-settlements', 'a1', 'x.pdf'],
    ['DAMAGE%2DSETTLEMENTS', 'a1', 'x.pdf'],
  ])('404s without reading the file: %s/…', async (...segments) => {
    const res = await get(segments);
    expect(res.status).toBe(404);
    expect(m.served).not.toHaveBeenCalled();
    expect(m.mapped).not.toHaveBeenCalled();
  });
});

describe('GET /api/media/[...path] — pre-open QC Log PDFs', () => {
  it.each([
    ['preopen-qc', 'c1', '0f8fad5b.pdf'],
    ['Preopen-QC', 'c1', 'x.pdf'],
    ['%70reopen-qc', 'c1', 'x.pdf'],
    ['PREOPEN%2DQC', 'c1', 'x.pdf'],
  ])('404s without reading the file: %s/…', async (...segments) => {
    const res = await get(segments);
    expect(res.status).toBe(404);
    expect(m.served).not.toHaveBeenCalled();
    expect(m.mapped).not.toHaveBeenCalled();
  });
});
