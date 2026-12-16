import { readFileSync } from 'node:fs';
import { parse, type Rule } from 'postcss';
import { expect, it } from 'vitest';

const stylesheet = parse(readFileSync('src/app/globals.css', 'utf8'));

function legacyDeclarations(selector: string) {
  const matches: Rule[] = [];
  stylesheet.walkRules('body:not(:has(.dashboard-theme))', (block) => {
    block.each((child) => {
      if (child.type === 'rule' && child.selector === selector) matches.push(child);
    });
  });
  expect(matches).toHaveLength(1);
  const declarations = new Map<string, string>();
  matches[0].each((child) => {
    if (child.type === 'decl') declarations.set(child.prop, child.value);
  });
  return declarations;
}

it.each([
  '.dashboard-button:focus-visible',
  '.kit-text-field:not(.kit-native-field):focus-visible',
  '.dashboard-control[role="combobox"]:is(:focus-visible, [aria-expanded="true"])',
])('keeps a single shadow ring on legacy %s', (selector) => {
  const declarations = legacyDeclarations(selector);
  expect(declarations.get('box-shadow')).toMatch(/^0 0 0 [12]px /);
  expect(declarations.get('outline')).toBe('none');
});

it('keeps legacy confirmation fields at their natural height without transitions', () => {
  const declarations = legacyDeclarations('.kit-confirm-field');
  expect(declarations.get('height')).toBe('auto');
  expect(declarations.get('transition')).toBe('none');
});

const raised = 'var(--color-surface-raised)';
const disabled = { background: 'var(--color-disabled-bg)', color: 'var(--color-disabled-fg)' };
const placeholder = 'var(--color-neutral-400)';

it.each([
  ['.dashboard-button:disabled', { background: 'var(--color-neutral-100)', color: placeholder, 'border-color': 'var(--color-neutral-200)' }],
  ['.dashboard-button[data-variant="primary"]:disabled', { background: 'var(--color-neutral-200)', 'border-color': 'var(--color-neutral-300)' }],
  ['.kit-text-field:not(.kit-native-field)::placeholder, .kit-select-placeholder', { color: placeholder }],
  ['[data-locked-adornment]', { display: 'none' }],
  ['[data-legacy-chevron]', { visibility: 'visible' }],
  ['input.kit-text-field:not(.kit-native-field)[readonly]:not(:disabled)', { background: 'var(--color-neutral-50)', color: 'var(--color-neutral-600)', cursor: 'revert' }],
  ['textarea.kit-text-field:not(.kit-native-field)[readonly]:not(:disabled)', { background: raised, cursor: 'revert' }],
  ['.kit-text-field:not(.kit-native-field):disabled', { cursor: 'auto', background: raised, 'border-color': 'var(--color-control-border)', color: 'var(--color-ink)' }],
  ['.kit-search-field[readonly]:not(:disabled)', { background: raised, cursor: 'revert' }],
  ['.kit-search-field:disabled, .kit-case-field:disabled, .kit-multi-locked, .kit-multi-locked > input', { ...disabled, 'border-color': 'var(--color-warm-border)', cursor: 'not-allowed' }],
  ['.kit-multi-locked > span', disabled],
  ['.dashboard-control[role="combobox"]:disabled', { cursor: 'not-allowed', background: 'var(--color-muted-bg)', 'border-color': 'var(--color-control-border)', color: placeholder }],
] as const)('preserves legacy declarations for %s', (selector, expected) => {
  expect(Object.fromEntries(legacyDeclarations(selector))).toMatchObject(expected);
});

it('keeps one shadow ring on legacy interactive elements', () => {
  const matches: Rule[] = [];
  stylesheet.walkRules('body:not(:has(.dashboard-theme)) .interactive:focus-visible', rule => { matches.push(rule); });
  expect(matches).toHaveLength(1);
  expect(matches[0].nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ prop: 'outline', value: 'none' }),
    expect.objectContaining({ prop: 'box-shadow', value: expect.stringContaining('var(--color-primary)') }),
  ]));
});
