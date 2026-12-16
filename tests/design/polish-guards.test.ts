import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fadedDisabledRules, scanScope } from './scan';

// Start at the disabled variant so preceding variants (e.g. hover:) are immaterial.
const disabledOpacity = /(?:disabled|data-\[disabled\]):(?:[^\s'"`{}:]+:)*!?opacity-/;
// Numeric utilities below 100, plus arbitrary fractions and percentages below full opacity.
const conditionalFade = /(?:disabled|busy|empty)\s*(?:\?|&&)[^\n]*opacity-(?:\d{1,2}(?:\.\d+)?(?![\d.])|\[(?:0|0?\.\d+|\d{1,2}(?:\.\d+)?%)\])/;

describe('disabled controls are never faded (dashboard)', () => {
  it('recognises stacked disabled variants without crossing class boundaries', () => {
    for (const prefix of ['disabled:hover:', 'hover:disabled:', 'aria-disabled:', 'group-disabled:', 'peer-disabled:', 'has-disabled:', 'data-[disabled]:focus:hover:']) {
      expect(prefix + 'opacity-50').toMatch(disabledOpacity);
    }
    expect('disabled:bg-disabled-bg hover:opacity-80').not.toMatch(disabledOpacity);
  });
  it('recognises conditional fades below full opacity', () => {
    for (const value of ['0', '5', '30', '70', '99', '[.5]', '[0.7]', '[95%]']) {
      expect("busy ? 'opacity-" + value + "' : ''").toMatch(conditionalFade);
    }
    for (const value of ['100', '[1]', '[100%]']) {
      expect("empty && 'opacity-" + value + "'").not.toMatch(conditionalFade);
    }
  });
  it('no disabled:opacity utility', () => {
    expect(scanScope('dashboard', disabledOpacity, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('dashboard', /disabled:text-neutral-[34]00/, 'disabled-fade')).toEqual([]);
  });
  it('no conditional fade on a disabled or busy control', () => {
    expect(scanScope('dashboard', conditionalFade, 'disabled-fade')).toEqual([]);
  });
});
describe('focus ring (kit)', () => {
  it('no accent ring and no white ring offset', () => {
    expect(scanScope('kit', /focus-visible:ring-\[(?:var\(--color-primary\)|color-mix[^\]]*--color-primary)|focus-visible:ring-offset-white/, 'focus-ring')).toEqual([]);
  });
});
describe('CSS never fades a disabled control', () => {
  it('no :disabled rule with opacity below 1', () => {
    expect(fadedDisabledRules('dashboard')).toEqual([]);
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
