import { describe, expect, it } from 'vitest';
import { redactSecrets, safeProviderMessage } from './redact';

describe('redactSecrets', () => {
  it('removes the exact key, bearer tokens, key headers and sk-style tokens', () => {
    const key = 'plainkeywithoutprefix1234567890';
    const text = `bad key ${key}; Authorization: Bearer abc.def; x-api-key: zzz999; Incorrect API key provided: sk-proj-abc12***********wxyz; also sk-ant-api03-ABCDEFGHIJ`;
    const out = redactSecrets(text, key);
    expect(out).not.toContain(key);
    expect(out).not.toContain('abc.def');
    expect(out).not.toContain('zzz999');
    expect(out).not.toContain('sk-proj-abc12');
    expect(out).not.toContain('sk-ant-api03');
  });

  it('removes long key fragments echoed as prefix…suffix', () => {
    const key = 'gbai_0123456789abcdefXYZ987654321';
    const out = redactSecrets('key gbai_012…87654321 rejected', key);
    expect(out).not.toContain('87654321');
  });

  it('caps and collapses stored messages', () => {
    expect(safeProviderMessage('a\n\n b', undefined)).toBe('a b');
    expect(safeProviderMessage('x'.repeat(500)).length).toBe(300);
  });
});
