import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const flatDir = join(__dirname, 'flat');
const css = readdirSync(flatDir)
  .filter((f) => f.endsWith('.css'))
  .sort()
  .map((f) => readFileSync(join(flatDir, f), 'utf8'))
  .join('\n');
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');

function preludes(src: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const p = m[1].trim();
    if (p.startsWith('@')) continue;
    out.push(...p.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean));
  }
  return out;
}

describe('flat/*.css', () => {
  it('is @imported by globals.css for every file in src/app/flat', () => {
    const globals = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    const imported = [...globals.matchAll(/@import\s+"\.\/flat\/([^"]+\.css)"/g)].map((m) => m[1]).sort();
    const files = readdirSync(flatDir).filter((f) => f.endsWith('.css')).sort();
    expect(imported).toEqual(files);
  });
  it('keeps the toned-band rule and the page gutter in the shared primitives', () => {
    const prim = readFileSync(join(flatDir, 'primitives.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(prim).toMatch(/\.flat-band\[class\*="chip-"\]\s*\{\s*border-width:\s*0 0 1px/);
    expect(prim).toMatch(/\.flat-gutter\s*\{\s*padding-inline:\s*0\.75rem/);
    expect(prim).toMatch(/\.flat-gutter,/);
  });
  it('puts stat-strip labels on the page gutter', () => {
    expect(stripped).toMatch(/\.signature-stats > \.signature-stat\s*\{\s*padding-inline:\s*0\.75rem/);
    expect(stripped).toMatch(/\.signature-stats > \.signature-stat:first-child::before\s*\{\s*left:\s*0\.75rem/);
  });
  it('scopes every selector to flat pages', () => {
    const sels = preludes(stripped);
    expect(sels.length).toBeGreaterThan(10);
    for (const s of sels) {
      expect(s.startsWith('.dashboard-theme'), s).toBe(true);
      expect(s.includes('[data-layout="flat"]') || s.includes('.dashboard-main:has('), s).toBe(true);
    }
  });
  it('zeroes the sort button padding in the first/last header cell so labels line up with their cells', () => {
    expect(stripped).toMatch(/thead th:first-child:where\(:not\(\[colspan\]\)\) > button\s*\{\s*padding-inline-start: 0;/);
    expect(stripped).toMatch(/thead th:last-child:where\(:not\(\[colspan\]\)\) > button\s*\{\s*padding-inline-end: 0;/);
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
  it('is imported by globals.css, primitives before the Command Center adapters', () => {
    const globals = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    const prim = globals.indexOf('@import "./flat/primitives.css";');
    const cc = globals.indexOf('@import "./flat/command-center.css";');
    expect(prim).toBeGreaterThan(-1);
    expect(cc).toBeGreaterThan(prim);
    expect(existsSync(join(__dirname, 'flat-layout.css'))).toBe(false);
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

  describe('generic page pieces', () => {
    const F = '\\.dashboard-theme \\[data-layout="flat"\\]';
    const rule = (sel: string, body: string) => new RegExp(`${F} ${sel}\\s*\\{[^}]*${body}`);
    it('joins the stat strip with shared rules between cells', () => {
      expect(stripped).toMatch(rule('\\.signature-stats', 'gap:\\s*0'));
      expect(stripped).toMatch(rule('\\.signature-stats > \\.signature-stat', 'border:\\s*0'));
      expect(stripped).toMatch(rule('\\.signature-stats > \\.signature-stat', 'border-radius:\\s*0'));
      expect(stripped).toMatch(rule('\\.signature-stats > \\.signature-stat', 'border-right:\\s*1px solid var\\(--color-warm-border\\)'));
      expect(stripped).toMatch(rule('\\.signature-stats > \\.signature-stat:last-child', 'border-right:\\s*0'));
    });
    it('marks a pressed stat with an inset bar and keeps an inset focus outline', () => {
      expect(stripped).toMatch(rule('\\.signature-stat\\[aria-pressed="true"\\]', 'box-shadow:\\s*inset 3px 0 0 var\\(--color-primary\\)'));
      expect(stripped).toMatch(rule('\\.signature-stat\\[aria-pressed="true"\\]', 'background:\\s*var\\(--color-primary-100\\)'));
      expect(stripped).toMatch(rule('\\.signature-stat:focus-visible', 'outline:\\s*2px solid'));
      expect(stripped).toMatch(rule('\\.signature-stat:focus-visible', 'outline-offset:\\s*-2px'));
    });
    it('turns the tab track into an underline row', () => {
      expect(stripped).toMatch(rule('\\.flat-tab-track', 'background:\\s*transparent'));
      expect(stripped).toMatch(rule('\\.flat-tab-track', 'border-radius:\\s*0'));
      expect(stripped).toMatch(rule('\\.flat-tab-track', 'padding:\\s*0'));
      expect(stripped).toMatch(rule('\\.flat-tab-track', 'gap:\\s*0\\.25rem'));
      expect(stripped).toMatch(rule('\\.flat-tab', 'box-shadow:\\s*none'));
      expect(stripped).toMatch(rule('\\.flat-tab', 'border-bottom:\\s*2px solid transparent'));
      expect(stripped).toMatch(rule('\\.flat-tab:is\\(\\[aria-selected="true"\\][^{]*', 'border-bottom-color:\\s*var\\(--color-primary\\)'));
      expect(stripped).toMatch(rule('\\.flat-tab:is\\(\\[aria-selected="true"\\][^{]*', 'background:\\s*transparent'));
    });
    it('unframes tables, empty states and skeletons', () => {
      expect(stripped).toMatch(rule('\\.flat-table-frame', 'border:\\s*0[^}]*border-radius:\\s*0[^}]*box-shadow:\\s*none'));
      expect(stripped).toMatch(rule('\\.flat-table-error', 'border:\\s*0[^}]*border-radius:\\s*0'));
      expect(stripped).toMatch(rule('\\.empty-state', 'border:\\s*0[^}]*border-radius:\\s*0[^}]*box-shadow:\\s*none[^}]*background:\\s*transparent'));
      for (const c of ['skeleton-card', 'skeleton-block']) {
        expect(stripped, c).toMatch(rule(`\\.${c}(?:,[^{]*)?`, 'border:\\s*0[^}]*border-radius:\\s*0[^}]*box-shadow:\\s*none'));
      }
    });
    it('keeps a visible focus ring on flat tabs, heavier than the box-shadow reset', () => {
      expect(stripped).toMatch(rule('\\.flat-tab:focus-visible', 'outline:\\s*2px solid var\\(--color-primary-accessible\\)'));
      expect(stripped).toMatch(rule('\\.flat-tab:focus-visible', 'outline-offset:\\s*-2px'));
    });
    it('marks the active tab for aria-selected, aria-pressed and aria-current', () => {
      expect(stripped).toMatch(rule('\\.flat-tab:is\\(\\[aria-selected="true"\\], \\[aria-pressed="true"\\], \\[aria-current="true"\\]\\)', 'border-bottom-color:\\s*var\\(--color-primary\\)'));
    });
    it('keeps row and cell rules in the two-column stat strip below sm', () => {
      const mq = stripped.match(/@media \(max-width: 639px\)\s*\{([\s\S]*?)\n\}/);
      expect(mq).toBeTruthy();
      const body = mq![1];
      expect(body).toMatch(/\.signature-stats\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
      expect(body).toMatch(/\.signature-stat\s*\{[^}]*border-bottom:\s*1px solid var\(--color-warm-border\)/);
      expect(body).toMatch(/\.signature-stat:nth-child\(2n\)\s*\{[^}]*border-right:\s*0/);
      expect(body).toMatch(/:last-child:nth-child\(odd\)\s*\{[^}]*grid-column:\s*1 \/ -1/);
    });
    it('keeps the bottom rule on a skeleton card', () => {
      expect(stripped).toMatch(rule('\\.skeleton-card', 'border-bottom:\\s*1px solid var\\(--color-warm-border\\)'));
    });
    it('lets the empty-state rule beat the card-to-rule conversion (later, same weight)', () => {
      expect(stripped.indexOf('.flat-table-frame')).toBeGreaterThan(stripped.indexOf('.card:hover'));
      expect(stripped.indexOf('.empty-state')).toBeGreaterThan(stripped.indexOf('.card:hover'));
    });
  });
});
