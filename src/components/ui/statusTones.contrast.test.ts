import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, parseCssTokens, resolveToken } from '@/lib/color/contrast';
import { SEMANTIC_TONE_CLASSES } from './statusTones';
import { COUNT_TONE } from './tabs/tabStyles';

// WCAG AA for normal-size text: badges and counts are 12px.
const AA = 4.5;

// globals.css tokens are aliases of the generated --ds-* tier, so both files are read.
const readCss = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
const tokens = parseCssTokens(`${readCss('src/app/theme/themes.generated.css')}\n${readCss('src/app/globals.css')}`);

/** The CSS token a `bg-…` / `text-…` utility paints with, from an arbitrary var() or a theme colour. */
function tokenFor(classes: string, prefix: 'bg' | 'text'): string {
  const arbitrary = new RegExp(`(?:^|\\s)${prefix}-\\[var\\((--[\\w-]+)\\)\\]`).exec(classes);
  if (arbitrary) return arbitrary[1];
  const themed = new RegExp(`(?:^|\\s)${prefix}-([a-z]+-\\d{2,3})(?:\\s|$)`).exec(classes);
  if (themed) return `--color-${themed[1]}`;
  throw new Error(`No ${prefix} colour in "${classes}"`);
}

function pairFromClasses(classes: string): [fg: string, bg: string] {
  return [tokenFor(classes, 'text'), tokenFor(classes, 'bg')];
}

// Every pair a badge or count is drawn with. Class-derived pairs follow the
// components automatically; the rest are tokens used as fg-on-bg directly.
const PAIRS: [name: string, fg: string, bg: string][] = [
  ...Object.entries(SEMANTIC_TONE_CLASSES).map(([tone, cls]) => [`StatusBadge ${tone}`, ...pairFromClasses(cls)] as [string, string, string]),
  ...Object.entries(COUNT_TONE).map(([tone, cls]) => [`Tab count ${tone}`, ...pairFromClasses(cls)] as [string, string, string]),
  ['Accent violet', '--status-violet-fg', '--status-violet-bg'],
  ['Accent indigo', '--status-indigo-fg', '--status-indigo-bg'],
  ['Accent teal', '--status-teal-fg', '--status-teal-bg'],
  ['Group band count', '--color-neutral-500', '--color-muted-bg'],
  ['Gold text on gold wash', '--color-primary-accessible', '--color-primary-50'],
];

describe('badge and count contrast (globals.css tokens)', () => {
  it.each(PAIRS)('%s meets 4.5:1', (_name, fg, bg) => {
    const ratio = contrastRatio(resolveToken(tokens, fg), resolveToken(tokens, bg));
    expect(ratio).toBeGreaterThanOrEqual(AA);
  });
});
