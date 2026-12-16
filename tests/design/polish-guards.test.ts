import { describe, expect, it } from 'vitest';
import { cssRules, scanScope } from './scan';

describe('disabled controls are never faded (kit)', () => {
  it('no disabled:opacity utility', () => {
    expect(scanScope('kit', /(?:aria-|group-|peer-)?disabled:opacity-/, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('kit', /disabled:text-neutral-[34]00/, 'disabled-fade')).toEqual([]);
  });
});
describe('focus ring (kit)', () => {
  it('no accent ring and no white ring offset', () => {
    expect(scanScope('kit', /focus-visible:ring-\[(?:var\(--color-primary\)|color-mix[^\]]*--color-primary)|focus-visible:ring-offset-white/, 'focus-ring')).toEqual([]);
  });
});
describe('CSS never fades a disabled control', () => {
  it('no :disabled rule with opacity below 1', () => {
    const faded = cssRules('dashboard')
      .filter((rule) => /:disabled|\[disabled\]|\[aria-disabled|-disabled\b/.test(rule.selector))
      .filter((rule) => /opacity:\s*(?:0?\.\d+|0)\s*(?:;|$)/.test(rule.body))
      .map((rule) => `${rule.file}: ${rule.selector}`);
    expect(faded).toEqual([]);
  });
});
