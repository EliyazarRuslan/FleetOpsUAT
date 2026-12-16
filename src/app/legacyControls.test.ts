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
  expect(declarations.get('box-shadow')).toBeTruthy();
  expect(declarations.get('outline')).toBe('none');
});

it('keeps legacy confirmation fields at their natural height without transitions', () => {
  const declarations = legacyDeclarations('.kit-confirm-field');
  expect(declarations.get('height')).toBe('auto');
  expect(declarations.get('transition')).toBe('none');
});
