import { describe, it, expect } from 'vitest';
import { humanizeKey, isRenderablePhoto } from './format';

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
