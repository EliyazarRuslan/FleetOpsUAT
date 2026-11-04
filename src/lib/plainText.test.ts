import { describe, expect, it } from 'vitest';
import { jobTextError, plainText } from './plainText';

describe('plain operational text', () => {
  it.each(['<img src=x onerror=alert(1)>', '<script>alert(0)</script>', '</textarea><style>body{display:none}</style>'])('rejects markup %s', (value) => {
    expect(plainText(500).safeParse(value).success).toBe(false);
    expect(jobTextError({ address: value })).toContain('address');
    expect(jobTextError({ jobPic: value })).toContain('jobPic');
  });
  it.each(["O'Connor & Sons", '#02-01, 10 Raeburn Park', '陈伟', 'A / B', ''])('preserves text without storage encoding: %s', (value) => {
    expect(plainText(500).parse(value)).toBe(value);
  });
  it('preserves nullable/absent job fields and enforces type and length', () => {
    expect(jobTextError({ address: null })).toBeNull();
    expect(jobTextError({})).toBeNull();
    expect(jobTextError({ jobPic: 123 })).not.toBeNull();
    expect(jobTextError({ address: 'a'.repeat(501) })).not.toBeNull();
  });
});
