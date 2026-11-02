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

  it('redacts api_key / apikey / access_token fields in JSON, query and header forms', () => {
    const text = '{"api_key": "AAA111bbb"} apikey=CCC222ddd access_token: EEE333fff ?access_token=GGG444hhh';
    const out = redactSecrets(text);
    for (const v of ['AAA111bbb', 'CCC222ddd', 'EEE333fff', 'GGG444hhh']) expect(out).not.toContain(v);
    expect(out).toContain('[key]');
  });

  it('redacts any 8-character window of the key, including the middle', () => {
    const key = 'gbai_ABCDEFGH12345678ijklmnop';
    for (let i = 0; i + 8 <= key.length; i++) {
      const fragment = key.slice(i, i + 8);
      expect(redactSecrets(`echo ${fragment} end`, key)).not.toContain(fragment);
    }
    expect(redactSecrets('echo 1234567 end', key)).toContain('1234567');
  });

  it('caps and collapses stored messages', () => {
    expect(safeProviderMessage('a\n\n b', undefined)).toBe('a b');
    expect(safeProviderMessage('x'.repeat(500)).length).toBe(300);
  });
});
