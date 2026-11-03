import { describe, it, expect } from 'vitest';
import { humanizeKey, isRenderablePhoto, photoCaption, visibleMeta } from './format';

describe('isRenderablePhoto', () => {
  it('accepts the two upload paths the timeline sources emit', () => {
    expect(isRenderablePhoto('/uploads/breakdown/123.jpg')).toBe(true);
    expect(isRenderablePhoto('/api/uploads/claims/456.jpg')).toBe(true);
  });

  it('rejects anything that would leave the app or execute', () => {
    expect(isRenderablePhoto('https://evil.example/x.jpg')).toBe(false);
    expect(isRenderablePhoto('//evil.example/x.jpg')).toBe(false);
    expect(isRenderablePhoto('javascript:alert(1)')).toBe(false);
    expect(isRenderablePhoto('data:image/svg+xml;base64,AAA')).toBe(false);
    expect(isRenderablePhoto('')).toBe(false);
  });
});

describe('humanizeKey', () => {
  it('reads snake_case and camelCase meta keys as labels', () => {
    expect(humanizeKey('workshop_name')).toBe('Workshop name');
    expect(humanizeKey('cceOwner')).toBe('Cce Owner');
    expect(humanizeKey('scope')).toBe('Scope');
  });
});

describe('visibleMeta', () => {
  it('drops internal ids — by label and by shape', () => {
    expect(visibleMeta({
      Module: 'Fleet Listing',
      Record: '42',
      'Record ID': 'abc',
      Vehicle: 'cmabc123def456ghi789jkl',
      Ref: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
      'Breakdown case': 'BD-0007',
      Workshop: 'Ah Hock',
    })).toEqual([['Module', 'Fleet Listing'], ['Breakdown case', 'BD-0007'], ['Workshop', 'Ah Hock']]);
  });
  it('drops blank values', () => {
    expect(visibleMeta({ Notes: '' })).toEqual([]);
    expect(visibleMeta(undefined)).toEqual([]);
  });
});

describe('photoCaption', () => {
  it('reads date and plate', () => {
    expect(photoCaption('2026-10-12T02:00:00.000Z', 'SGA1234A')).toMatch(/^\d{1,2} \w{3} 2026 · SGA1234A$/);
  });
  it('falls back to whichever part exists', () => {
    expect(photoCaption('', 'SGA1234A')).toBe('SGA1234A');
  });
});
