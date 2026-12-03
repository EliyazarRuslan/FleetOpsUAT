import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'flat-layout.css'), 'utf8');
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');

function preludes(src: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const p = m[1].trim();
    if (p.startsWith('@')) continue;
    out.push(...p.split(',').map((s) => s.trim()).filter(Boolean));
  }
  return out;
}

describe('flat-layout.css', () => {
  it('scopes every selector to flat pages', () => {
    const sels = preludes(stripped);
    expect(sels.length).toBeGreaterThan(10);
    for (const s of sels) {
      expect(s.startsWith('.dashboard-theme'), s).toBe(true);
      expect(s.includes('[data-layout="flat"]') || s.includes('.dashboard-main:has('), s).toBe(true);
    }
  });
  it('uses tokens only and keeps focus outlines', () => {
    expect(stripped).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(stripped).not.toMatch(/rgba?\(|hsl\(/);
    expect(stripped).not.toMatch(/outline:\s*(none|0)/);
  });
  it('keeps the tone border of a chip-* band', () => {
    for (const tone of ['success', 'warning', 'danger', 'info']) {
      const re = new RegExp(`\\.flat-band\\.chip-${tone}\\s*\\{[^}]*border-color:\\s*color-mix\\(in srgb, var\\(--status-${tone}-fg\\)`);
      expect(stripped, tone).toMatch(re);
    }
  });
  it('marks a past day with open jobs as an inset danger bar, keeping the selection bar', () => {
    expect(stripped).toMatch(/\.flat-past-open\s*\{[^}]*box-shadow:\s*inset 0 2px 0 var\(--color-danger\)/);
    expect(stripped).toMatch(/\.flat-selected\.flat-past-open\s*\{[^}]*var\(--color-primary\)[^}]*var\(--color-danger\)/);
  });
  it('flattens job-detail sections (toggle, unbox, in-section tables)', () => {
    expect(stripped).toMatch(/\.flat-section > \.flat-toggle\s*\{[^}]*padding:\s*0/);
    expect(stripped).toMatch(/\.flat-unbox\s*\{[^}]*border:\s*0/);
    expect(stripped).toMatch(/\.flat-section thead th:first-child/);
    // A tinted-header table keeps a gutter on its outer cells (more specific than the zeroing rule above).
    expect(stripped).toMatch(/table\.flat-tinted-table thead th:first-child[^{]*\{[^}]*padding-inline-start:\s*0\.75rem/);
    expect(stripped).toMatch(/table\.flat-tinted-table thead th:last-child[^{]*\{[^}]*padding-inline-end:\s*0\.75rem/);
  });
  it('is imported by globals.css', () => {
    expect(readFileSync(join(__dirname, 'globals.css'), 'utf8')).toContain('@import "./flat-layout.css";');
  });
  it('keeps calendar keyboard focus visible over the inset marks (inset outline, not an outer ring)', () => {
    expect(stripped).toMatch(/\.flat-cal-day:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-primary-accessible\)[^}]*outline-offset:\s*-2px/);
  });
  it('gives selected and weekend calendar days their own hover', () => {
    expect(stripped).toMatch(/\.flat-cal-day\.flat-selected:hover\s*\{[^}]*background:/);
    expect(stripped).toMatch(/\.flat-cal-day\.flat-cal-weekend:hover\s*\{[^}]*background:/);
  });
  it('leaves full-width (colspan) cells out of the table gutter rule', () => {
    const generic = preludes(stripped).filter((sel) => /^\.dashboard-theme \[data-layout="flat"\] (thead th|tbody td):(first|last)-child/.test(sel));
    expect(generic.length).toBeGreaterThanOrEqual(8);
    for (const sel of generic) expect(sel, sel).toContain(':where(:not([colspan]))');
  });
  it('stacks the job detail until 80rem, then splits it 3fr / 2fr', () => {
    expect(stripped).toMatch(/@media \(min-width: 48rem\)\s*\{[\s\S]*\.flat-cols\.flat-cols-detail\s*\{[^}]*grid-template-columns:\s*1fr/);
    expect(stripped).toMatch(/@media \(min-width: 80rem\)\s*\{[\s\S]*\.flat-cols\.flat-cols-detail\s*\{[^}]*grid-template-columns:\s*minmax\(0, 3fr\) minmax\(0, 2fr\)/);
  });
  it('zeroes the space-y margin on every rail child, the first one included', () => {
    expect(stripped).toMatch(/\.cc-rail > \*\s*\{[^}]*margin-block:\s*0/);
    expect(stripped).not.toMatch(/\.cc-rail > \* \+ \*/);
  });
  it('outweighs the table-view toolbar rule in globals.css (imported after this file)', () => {
    expect(stripped).toMatch(/\.cc-workspace\[data-view="table"\] > \.flat-toolbar\s*\{[^}]*padding:\s*0\.75rem/);
    expect(css).toMatch(/import order/i);
  });
  it('keeps the Early Job note amber as a flat band', () => {
    expect(stripped).toMatch(/\.flat-early-note\s*\{[^}]*border-radius:\s*0[^}]*\}/);
    expect(stripped).toMatch(/\.flat-early-note\s*\{[^}]*var\(--status-warning-bg\)/);
    expect(stripped).toMatch(/\.flat-early-note\s*\{[^}]*var\(--status-warning-fg\)/);
  });
});
