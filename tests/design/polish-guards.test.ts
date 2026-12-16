import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cssRules, scanScope } from './scan';

describe('disabled controls are never faded (dashboard)', () => {
  it('no disabled:opacity utility', () => {
    expect(scanScope('dashboard', /(?:aria-|group-|peer-)?disabled:opacity-/, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('dashboard', /disabled:text-neutral-[34]00/, 'disabled-fade')).toEqual([]);
  });
  it('no conditional fade on a disabled or busy control', () => {
    expect(scanScope('dashboard', /(?:disabled|busy|empty)\s*(?:\?|&&)[^\n]*opacity-(?:40|50|60)/, 'disabled-fade')).toEqual([]);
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
      .filter((rule) => /opacity:\s*(?:0?\.\d+|0)\s*(?:!important\s*)?(?:;|$)/.test(rule.body))
      .map((rule) => `${rule.file}: ${rule.selector}`);
    expect(faded).toEqual([]);
  });
});

// These rules have no class in any component, so deleting one breaks nothing
// that a render test can see. Composite controls (search, multi-select) hide
// their inner rings and rely on the wrapper rule for their only focus
// indicator; the legacy block keeps /m, /q, /r, /j, /v and login on today's
// look (spec: "keep today's look") while the kit changes underneath them.
describe('global rules the kit depends on', () => {
  const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\s+/g, ' ');
  const legacyStart = css.indexOf('body:not(:has(.dashboard-theme)) {');
  const legacy = css.slice(legacyStart, css.indexOf('.interactive:focus-visible:not([class*="rounded"])', legacyStart));

  it('composite controls keep a wrapper focus outline', () => {
    expect(css).toMatch(/\.control-composite:focus-within:has\(:focus-visible\) \{ outline: 2px solid var\(--color-focus\); outline-offset: 2px; \}/);
    expect(css).toContain('.control-composite:focus-within :focus-visible { outline: none; box-shadow: none; }');
  });

  it('routes outside the dashboard keep the earlier disabled and focus rules', () => {
    expect(legacyStart).toBeGreaterThan(-1);
    expect(css).toContain('body:not(:has(.dashboard-theme)) .interactive:focus-visible {');
    for (const selector of [
      '.dashboard-button:focus-visible {',
      '.dashboard-button:disabled {',
      '.dashboard-button[data-variant="primary"]:disabled {',
      '.kit-text-field::placeholder, .kit-select-placeholder {',
      '.kit-text-field:focus-visible {',
      '[data-locked-adornment] { display: none; }',
      'input.kit-text-field[readonly]:not(:disabled) {',
      'textarea.kit-text-field[readonly]:not(:disabled) {',
      '.kit-text-field:disabled {',
      '[data-legacy-chevron] { visibility: visible; }',
      '.dashboard-control[role="combobox"]:is(:focus-visible, [aria-expanded="true"]) {',
      '.dashboard-control[role="combobox"]:disabled {',
    ]) expect(legacy, selector).toContain(selector);
  });
});
