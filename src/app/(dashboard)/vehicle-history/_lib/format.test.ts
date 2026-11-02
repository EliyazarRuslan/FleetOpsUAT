import { describe, it, expect } from 'vitest';
import { formatDay, humanizeKey, isRenderablePhoto } from './format';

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

describe('formatDay', () => {
  it('renders the Singapore date as "dd Mon yyyy" with "Sep"', () => {
    expect(formatDay('2026-09-02T02:24:00Z')).toBe('02 Sep 2026');
    expect(formatDay('2026-11-02T16:05:00Z')).toBe('03 Nov 2026');
  });

  it('keeps the em dash for missing or invalid input', () => {
    expect(formatDay(null)).toBe('—');
    expect(formatDay('')).toBe('—');
    expect(formatDay('not a date')).toBe('—');
  });
});
