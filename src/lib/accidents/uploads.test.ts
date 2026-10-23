import { describe, expect, it } from 'vitest';
import { isAccidentUploadPath, isAccidentUploadUrl } from './uploads';

describe('accident uploads', () => {
  it('recognises the bucket however it is cased', () => {
    expect(isAccidentUploadPath(['accident-reports', 'r1', 'x.pdf'])).toBe(true);
    expect(isAccidentUploadPath(['Accident-Reports', 'x.jpg'])).toBe(true);
    expect(isAccidentUploadPath(['vehicle-condition', 'accident-reports'])).toBe(false);
    expect(isAccidentUploadPath([])).toBe(false);
  });

  it('accepts only server-issued urls', () => {
    expect(isAccidentUploadUrl('/uploads/accident-reports/cabc/mu1/0f8fad5b.jpg')).toBe(true);
    expect(isAccidentUploadUrl('/uploads/accident-reports/a1/r1/0f8fad5b-d9cb.pdf')).toBe(true);
    for (const bad of ['/uploads/other/x.jpg', '/uploads/accident-reports/../x.pdf', 'https://x/uploads/accident-reports/a/b.pdf', null]) {
      expect(isAccidentUploadUrl(bad)).toBe(false);
    }
  });
});

describe('accident bucket — decoded check (defence in depth behind the private root)', () => {
  it('sees through percent-encoding', () => {
    expect(isAccidentUploadPath(['%61ccident-reports', 'r1', 'x.pdf'])).toBe(true);
    expect(isAccidentUploadPath(['ACCIDENT%2DREPORTS', 'x.pdf'])).toBe(true);
    expect(isAccidentUploadPath(['accident-reports%2Fr1%2Fx.pdf'])).toBe(true);
    expect(isAccidentUploadPath(['%2561ccident-reports', 'x.pdf'])).toBe(true);
  });
});
