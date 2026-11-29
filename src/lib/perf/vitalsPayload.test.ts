import { describe, expect, it } from 'vitest';
import { normalisePagePath, surfaceOf, toVitalsPayload, vitalsPayloadSchema } from './vitalsPayload';

describe('normalisePagePath', () => {
  it('drops the query and hash', () => {
    expect(normalisePagePath('/command-center?date=2026-11-29#x')).toBe('/command-center');
  });

  it('replaces record ids, uuids and plates so pages group together and carry no ids', () => {
    expect(normalisePagePath('/jobs/12345')).toBe('/jobs/:id');
    expect(normalisePagePath('/v/jobs/6f1c2a4e-1b2c-4d5e-8f90-123456789abc')).toBe('/v/jobs/:id');
    expect(normalisePagePath('/fleet/SNL451C/history')).toBe('/fleet/:id/history');
    expect(normalisePagePath('/accidents/incidents/AC-000412')).toBe('/accidents/incidents/:id');
  });

  it('keeps ordinary route words', () => {
    expect(normalisePagePath('/m/assignments/detailing')).toBe('/m/assignments/detailing');
    expect(normalisePagePath('/vehicle-history')).toBe('/vehicle-history');
    expect(normalisePagePath('/')).toBe('/');
  });
});

describe('surfaceOf', () => {
  it('names the app surface from the path', () => {
    expect(surfaceOf('/m/jobs')).toBe('mobile');
    expect(surfaceOf('/m')).toBe('mobile');
    expect(surfaceOf('/v/jobs/:id')).toBe('vendor');
    expect(surfaceOf('/command-center')).toBe('web');
    expect(surfaceOf('/media')).toBe('web');
  });
});

describe('toVitalsPayload', () => {
  it('builds a payload the server schema accepts', () => {
    const payload = toVitalsPayload(
      { name: 'LCP', value: 2310.4, rating: 'needs-improvement', navigationType: 'navigate' },
      '/jobs/991?tab=photos',
      '4g',
    );
    expect(payload).toEqual({
      name: 'LCP',
      value: 2310,
      rating: 'needs-improvement',
      navigationType: 'navigate',
      page: '/jobs/:id',
      net: '4g',
    });
    expect(vitalsPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it('keeps CLS precision (it is a unitless score, not ms)', () => {
    const payload = toVitalsPayload({ name: 'CLS', value: 0.123456, rating: 'needs-improvement' }, '/', undefined);
    expect(payload?.value).toBe(0.1235);
  });

  it('ignores metrics it does not report', () => {
    expect(toVitalsPayload({ name: 'Next.js-hydration', value: 10, rating: 'good' }, '/', undefined)).toBeNull();
  });
});

describe('vitalsPayloadSchema', () => {
  it('rejects junk', () => {
    expect(vitalsPayloadSchema.safeParse({ name: 'LCP', value: -1, rating: 'good', page: '/' }).success).toBe(false);
    expect(vitalsPayloadSchema.safeParse({ name: 'XSS', value: 1, rating: 'good', page: '/' }).success).toBe(false);
    expect(
      vitalsPayloadSchema.safeParse({ name: 'LCP', value: 1, rating: 'good', page: '/<script>' }).success,
    ).toBe(false);
    expect(
      vitalsPayloadSchema.safeParse({ name: 'LCP', value: 1, rating: 'good', page: '/a', extra: 'x' }).success,
    ).toBe(false);
  });
});
