import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../src/lib/theme/palettes';
import { CAT_PALETTE } from '../../src/components/charts/chart-tokens';
import { darkBlock, darkCss, darkToken, resolveToken as token } from './resolve-token';

const css = readFileSync('src/app/globals.css', 'utf8');
function luminance(hex: string): number {
  const rgb = hex.replace('#', '').match(/.{2}/g)!.map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(fg: string, bg: string): number {
  return hexContrast(token(fg), token(bg));
}

describe('FleetOps enhanced text contrast', () => {
  for (const fg of ['--color-charcoal', '--color-ink', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600', '--color-gb-ink-soft']) {
    for (const bg of ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-primary-50', '--color-primary-100']) {
      it(`${fg} on ${bg} meets 7:1`, () => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(7);
      });
    }
  }
  it('keeps gold legible on charcoal', () => {
    expect(contrast('--color-primary', '--color-charcoal')).toBeGreaterThanOrEqual(7);
  });
  it('keeps the slate initials avatar legible in light and dark', () => {
    expect(contrast('--color-avatar-fg', '--color-avatar-bg')).toBeGreaterThanOrEqual(7);
    // dark.css must not re-tint the avatar (neutral-700 flips light there).
    expect(readFileSync('src/app/dark.css', 'utf8')).not.toMatch(/--color-avatar-(?:bg|fg)\s*:/);
    expect(css).not.toMatch(/--color-avatar-bg:\s*var\(--color-neutral-/);
  });
  it('keeps neutral badge text legible', () => {
    expect(contrast('--status-neutral-fg', '--status-neutral-bg')).toBeGreaterThanOrEqual(7);
  });
});

const paletteCss = readFileSync('src/app/palettes.css', 'utf8');

function paletteBlock(id: string): string {
  const match = paletteCss.match(new RegExp(`:root\\[data-palette="${id}"\\]\\s*\\{([^}]+)\\}`));
  if (!match) throw new Error(`Missing palette block ${id}`);
  return match[1];
}
/** Token value inside a palette block, falling back to the base theme. */
function paletteToken(id: string, name: string): string {
  const own = paletteBlock(id).match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
  return own ?? token(name);
}
function hexContrast(fgHex: string, bgHex: string): number {
  const a = luminance(fgHex);
  const b = luminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('palette registry ↔ palettes.css', () => {
  it('has a CSS block for every non-default palette and a swatch for every palette', () => {
    for (const { id } of PALETTES) {
      if (id !== 'paper-gold') expect(() => paletteBlock(id)).not.toThrow();
      expect(paletteCss).toContain(`.palette-swatch[data-swatch="${id}"]`);
    }
  });
  it('has no CSS block for an unknown palette', () => {
    const ids = [...paletteCss.matchAll(/:root\[data-palette="([\w-]+)"\]/g)].map((m) => m[1]);
    expect(ids.every((id) => PALETTES.some((p) => p.id === id))).toBe(true);
  });
});

const PRIMARY_FILLS = ['--color-primary', '--color-primary-light', '--color-primary-lighter', '--color-primary-dark', '--color-primary-hover'];
const REQUIRED_TOKENS = [
  '--color-primary', '--color-primary-light', '--color-primary-lighter', '--color-primary-dark', '--color-primary-hover',
  '--color-primary-50', '--color-primary-100', '--color-primary-accessible', '--color-primary-accessible-hover',
  '--color-on-primary', '--color-primary-on-dark', '--color-cream', '--color-surface', '--color-neutral-100',
  '--color-warm-border', '--color-neutral-200', '--color-muted-bg', '--color-neutral-50',
];

describe('every palette block defines every required token', () => {
  for (const { id } of PALETTES.filter((p) => p.id !== 'paper-gold')) {
    it(`${id} overrides all ${REQUIRED_TOKENS.length} tokens`, () => {
      const block = paletteBlock(id);
      for (const name of REQUIRED_TOKENS) expect(block, name).toMatch(new RegExp(`${name}:\\s*#[0-9A-Fa-f]{6};`));
    });
  }
});

describe('every palette keeps enhanced contrast', () => {
  const ink = ['--color-charcoal', '--color-ink', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600'];
  const light = ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-primary-50', '--color-primary-100'];
  for (const { id } of PALETTES.filter((p) => p.id !== 'paper-gold')) {
    for (const fg of ink) {
      for (const bg of light) {
        it(`${id}: ${fg} on ${bg} meets 7:1`, () => {
          expect(hexContrast(paletteToken(id, fg), paletteToken(id, bg))).toBeGreaterThanOrEqual(7);
        });
      }
    }
    for (const fill of PRIMARY_FILLS) {
      it(`${id}: on-primary label on ${fill} meets 4.5:1`, () => {
        expect(hexContrast(paletteToken(id, '--color-on-primary'), paletteToken(id, fill))).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${id}: primary-on-dark on charcoal meets 7:1`, () => {
      expect(hexContrast(paletteToken(id, '--color-primary-on-dark'), token('--color-charcoal'))).toBeGreaterThanOrEqual(7);
    });
  }
  for (const fill of PRIMARY_FILLS) {
    it(`paper-gold: on-primary label on ${fill} meets 4.5:1`, () => {
      expect(contrast('--color-on-primary', fill)).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('paper-gold on-primary and on-dark defaults are legible', () => {
    expect(contrast('--color-on-primary', '--color-primary')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('--color-primary-on-dark', '--color-charcoal')).toBeGreaterThanOrEqual(7);
  });
});

describe('accent text routes through palette-safe tokens', () => {
  it('primary Button label uses --color-on-primary', () => {
    const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
    expect(button).toContain('text-[var(--color-on-primary)]');
    expect(button).not.toMatch(/border-\[var\(--color-primary\)\] text-\[var\(--color-charcoal\)\]/);
  });

  it('keeps the chrome mark legible and separate from the fixed-dark accent', () => {
    expect(contrast('--color-chrome-mark', '--color-chrome')).toBeGreaterThanOrEqual(7);
    expect(readFileSync('src/components/layout/Sidebar.tsx', 'utf8')).toContain('text-chrome-mark');
    expect(readFileSync('src/components/layout/NavItemLink.tsx', 'utf8')).toContain('bg-chrome-mark');
    const tv = readFileSync('src/app/(dashboard)/management-dashboard/_components/TvMode.tsx', 'utf8');
    expect(tv).toContain('text-[var(--color-primary-on-dark)]');
  });

  it('keeps raw accent text off light content bands', () => {
    // Production turned these former charcoal bands light; accent text must not
    // come back as the raw palette colour.
    for (const file of [
      'src/components/fleet/DispatchModal.tsx',
      'src/components/incentives/time-record/DayReceiptRows.tsx',
      'src/components/incentives/time-record/EarningsPulse.tsx',
      'src/components/incentives/TimesheetTab.tsx',
      'src/components/replacements/BoardLayout.tsx',
      'src/app/(dashboard)/replacements/_components/PoolTableLg.tsx',
      'src/components/accidents/GroupedAccidentTable.tsx',
      'src/components/vehicle-availability/GroupedAvailabilityTable.tsx',
      'src/components/vehicle-availability/StandbyVehicleTab.tsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).not.toContain('text-[var(--color-primary)]');
    }
  });

  it('uses the chrome mark for the current icon and chrome focus for the outline', () => {
    const rules = [...css.matchAll(/(\.dashboard-shell[^{]*)\{([^}]*)\}/g)];
    for (const [selector, name] of [
      ['.nav-link[aria-current="page"] svg', '--color-chrome-mark'],
      [':focus-visible', '--ds-chrome-focus'],
    ]) {
      const rule = rules.find((m) => m[1].includes(selector));
      expect(rule, selector).toBeTruthy();
      expect(rule![2], selector).toContain(`var(${name})`);
      expect(rule![2], selector).not.toContain('var(--color-primary)');
    }
  });

  it('legacy palettes keep the same high-contrast mark, focus and separate rail fill', () => {
    const bridge = paletteCss.match(/:root\[data-palette\]\s*\{([^}]+)\}/)?.[1];
    expect(bridge).toContain('--ds-chrome-mark: var(--color-primary-on-dark)');
    expect(bridge).toContain('--ds-chrome-focus: var(--color-primary-on-dark)');
    expect(paletteCss).toMatch(/:root\[data-palette\] \.nav-link \.bg-chrome-mark\s*\{\s*background-color: var\(--color-primary\)/);
  });

  it('charcoal icon tiles use --color-primary-on-dark', () => {
    expect(token('--color-neutral-800')).toBe(token('--color-charcoal'));
    expect(readFileSync('src/components/layout/AccessGuard.tsx', 'utf8')).toContain('bg-neutral-800');
    for (const file of ['src/components/layout/AccessGuard.tsx', 'src/app/(dashboard)/settings/_components/SystemSection.tsx']) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).toContain('text-[var(--color-primary-on-dark)]');
      expect(src, file).not.toMatch(/text-primary(?![\w-])/);
    }
  });

  it('modal eyebrows on the light --color-band-bg header use --color-primary-accessible', () => {
    expect(readFileSync('src/components/fleet/tabs/LastServicingField.tsx', 'utf8')).toContain('text-[var(--color-primary-accessible)]');
    // Production's modal standard dropped most eyebrows; none may return as raw accent text.
    const files = [
      'src/components/fleet/tabs/LastServicingField.tsx',
      'src/components/command-center/JobExpandModal.tsx',
      'src/components/command-center/PromoteModal.tsx',
      'src/components/command-center/SendToRunnerModal.tsx',
      'src/app/(dashboard)/command-center/_components/AssignReplacementModal.tsx',
      'src/app/(dashboard)/open-rentals/_components/ExchangeButton.tsx',
      'src/components/recoveries/SrtFormModal.tsx',
      'src/components/recoveries/SendToBreakdownRunnerModal.tsx',
    ];
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/(?:uppercase|tracking-eyebrow)[^"]*text-\[var\(--color-primary\)\]/);
    }
  });

  it('capacity bar is a semantic indicator that never follows the palette; button shadows follow the palette', () => {
    // Production's thin capacity bar is neutral until tight/full, then uses status tokens.
    const capacity = readFileSync('src/components/command-center/CapacityBar.tsx', 'utf8');
    expect(capacity).toContain('--status-danger-fg');
    expect(capacity).not.toContain('--color-primary');
    const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
    expect(button).not.toContain('rgba(245,166,35');
    expect(button).not.toContain('rgba(180,122,14');
    const start = button.indexOf('warning: cn(');
    expect(start).toBeGreaterThan(-1);
    const block = button.slice(start, button.indexOf('\n  ),', start));
    expect(block).toContain('--color-gb-gold');
    expect(block).not.toContain('--color-primary)');
  });
});

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

const ACCENT_FILLS = new Set(['bg-primary', 'bg-[var(--color-primary)]', 'bg-[var(--color-primary-dark)]']);
const CHARCOAL_TEXT = new Set(['text-charcoal', 'text-[var(--color-charcoal)]', 'text-ink']);

describe('labels on accent fills use --color-on-primary', () => {
  it('no className string pairs an accent fill with charcoal text', () => {
    const offenders: string[] = [];
    for (const file of [...tsxFiles('src/components'), ...tsxFiles('src/app/(dashboard)')]) {
      const src = readFileSync(file, 'utf8');
      // Pass 1: whole literals (backtick templates included). Pass 2: every quoted
      // literal on its own, so strings nested inside `${...}` are still checked.
      const literals = [
        ...src.matchAll(/(?:'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`)/g),
        ...src.matchAll(/(?:'([^'\n]*)'|"([^"\n]*)")/g),
      ].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '');
      for (const literal of literals) {
        const tokens = literal.split(/\s+/);
        if (tokens.some((t) => ACCENT_FILLS.has(t)) && tokens.some((t) => CHARCOAL_TEXT.has(t))) {
          offenders.push(`${file}: ${literal.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** dark.css with comments stripped — for structural assertions. */
const darkCode = darkCss.replace(/\/\*[\s\S]*?\*\//g, '').trim();
function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && (depth -= 1) === 0) return i;
  }
  return -1;
}

describe('dark.css structure', () => {
  it('is screen-only: every rule sits inside one @media screen wrapper (printing stays light)', () => {
    expect(darkCode.startsWith('@media screen {')).toBe(true);
    expect(closingBrace(darkCode, darkCode.indexOf('{'))).toBe(darkCode.length - 1);
  });
  it('sets the ring-offset colour inside a layer so explicit ring-offset utilities still win', () => {
    expect(darkCode).toMatch(/@layer base\s*\{\s*:root\[data-mode="dark"\] \*\s*\{\s*--tw-ring-offset-color:\s*var\(--color-surface-raised\);/);
  });
  it('.light-surface re-pins light text tokens for fixed-white panels', () => {
    const rule = darkCode.match(/:root\[data-mode="dark"\] \.light-surface\s*\{([^}]*)\}/)?.[1] ?? '';
    for (const name of ['--color-ink', '--color-neutral-500', '--color-neutral-600', '--color-neutral-700', '--color-warm-border', '--color-neutral-200']) {
      expect(rule, name).toContain(`${name}:`);
    }
    for (const fg of ['--color-ink', '--color-neutral-500', '--color-neutral-600']) {
      const value = rule.match(new RegExp(`${fg}:\\s*(#[0-9A-Fa-f]{6})`))?.[1];
      expect(hexContrast(value!, '#FFFFFF'), fg).toBeGreaterThanOrEqual(7);
    }
  });
  it('restyles Leaflet popups for dark', () => {
    expect(darkCode).toMatch(/:root\[data-mode="dark"\] :is\(\.leaflet-popup-content-wrapper,\s*\.leaflet-popup-tip\)\s*\{[^}]*background:\s*var\(--color-surface-raised\)[^}]*color:\s*var\(--color-ink\)/);
  });
});

describe('dark mode tokens (src/app/dark.css)', () => {
  it('is imported after palettes.css so it wins the specificity tie', () => {
    expect(css.indexOf('@import "./dark.css"')).toBeGreaterThan(css.indexOf('@import "./palettes.css"'));
  });
  it('never redefines per-palette fill tokens or the charcoal surface', () => {
    const declared = [...darkBlock.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
    for (const name of ['--color-on-primary', '--color-primary-on-dark', '--color-primary', '--color-charcoal']) {
      expect(declared, name).not.toContain(name);
    }
    expect(declared.filter((n) => n.startsWith('--color-sidebar'))).toEqual([]);
  });

  const surfaces = ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-surface-overlay'];
  for (const fg of ['--color-ink', '--color-neutral-500', '--color-neutral-600', '--color-neutral-700', '--color-gb-ink-soft']) {
    for (const bg of surfaces) {
      it(`${fg} on dark ${bg} meets 7:1`, () => {
        expect(hexContrast(darkToken(fg), darkToken(bg))).toBeGreaterThanOrEqual(7);
      });
    }
  }
  it('inverse controls keep ≥7:1 in both themes; light inverse is pixel-identical to charcoal', () => {
    expect(token('--color-inverse')).toBe(token('--color-charcoal'));
    expect(token('--color-on-inverse')).toBe('#FFFFFF');
    expect(contrast('--color-on-inverse', '--color-inverse')).toBeGreaterThanOrEqual(7);
    expect(contrast('--color-on-inverse', '--color-inverse-hover')).toBeGreaterThanOrEqual(7);
    expect(hexContrast(darkToken('--color-on-inverse'), darkToken('--color-inverse'))).toBeGreaterThanOrEqual(7);
    expect(hexContrast(darkToken('--color-on-inverse'), darkToken('--color-inverse-hover'))).toBeGreaterThanOrEqual(7);
    // The selected control must stand out from the dark card it sits on.
    expect(hexContrast(darkToken('--color-inverse'), darkToken('--color-surface-raised'))).toBeGreaterThanOrEqual(7);
  });
  it('categorical chart colours are CSS variables: light hex unchanged, dark ≥3:1 on cards', () => {
    const LIGHT = ['#B45309', '#1D4ED8', '#047857', '#7C3AED', '#0891B2', '#BE185D'];
    expect(CAT_PALETTE).toEqual(LIGHT.map((_, i) => `var(--chart-cat-${i + 1})`));
    LIGHT.forEach((hex, i) => {
      expect(token(`--chart-cat-${i + 1}`)).toBe(hex);
      const dark = darkBlock.match(new RegExp(`--chart-cat-${i + 1}:\\s*(#[0-9A-Fa-f]{6});`))?.[1] ?? hex;
      expect(hexContrast(dark, darkToken('--color-surface-raised')), `slot ${i + 1}`).toBeGreaterThanOrEqual(3);
    });
  });
  it('warning Button pressed state keeps its label ≥4.5:1 in both themes', () => {
    const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
    const pct = Number(button.match(/active:bg-\[color-mix\(in_srgb,var\(--status-warning-bg\)_(\d+)%,var\(--color-gb-gold\)\)\]/)?.[1]);
    expect(pct).toBeGreaterThanOrEqual(75);
    const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5]
      .map((i) => Math.round(p * parseInt(a.slice(i, i + 2), 16) + (1 - p) * parseInt(b.slice(i, i + 2), 16)).toString(16).padStart(2, '0'))
      .join('');
    const gold = token('--color-gb-gold');
    expect(hexContrast(token('--status-warning-fg'), mix(token('--status-warning-bg'), gold, pct / 100))).toBeGreaterThanOrEqual(4.5);
    expect(hexContrast(darkToken('--status-warning-fg'), mix(darkToken('--status-warning-bg'), gold, pct / 100))).toBeGreaterThanOrEqual(4.5);
  });
  it('popovers sit visibly above cards', () => {
    expect(token('--color-surface-overlay')).toBe('#FFFFFF');
    expect(luminance(darkToken('--color-surface-overlay'))).toBeGreaterThan(luminance(darkToken('--color-surface-raised')));
    expect(luminance(darkToken('--color-overlay-ring'))).toBeGreaterThan(luminance(darkToken('--color-surface-overlay')));
  });
  it('aliases match their canonical dark tokens', () => {
    expect(darkToken('--color-surface')).toBe(darkToken('--color-cream'));
    expect(darkToken('--color-neutral-100')).toBe(darkToken('--color-cream'));
    expect(darkToken('--color-neutral-50')).toBe(darkToken('--color-muted-bg'));
    expect(darkToken('--color-neutral-200')).toBe(darkToken('--color-warm-border'));
  });
  it('band and table-header text stay legible', () => {
    expect(hexContrast(darkToken('--color-band-fg'), darkToken('--color-band-bg'))).toBeGreaterThanOrEqual(7);
    expect(hexContrast(darkToken('--color-band-fg-muted'), darkToken('--color-band-bg'))).toBeGreaterThanOrEqual(7);
    expect(hexContrast(darkToken('--gbcr-table-header-text'), darkToken('--gbcr-table-header-bg'))).toBeGreaterThanOrEqual(7);
    expect(hexContrast(darkToken('--color-command-fg'), darkToken('--color-command-bg'))).toBeGreaterThanOrEqual(7);
  });

  const onDark = (id: string) => (id === 'paper-gold' ? token('--color-primary-on-dark') : paletteToken(id, '--color-primary-on-dark'));
  for (const { id } of PALETTES) {
    for (const bg of ['--color-surface-raised', '--color-cream']) {
      it(`${id}: primary-on-dark on dark ${bg} meets 7:1`, () => {
        expect(hexContrast(onDark(id), darkToken(bg))).toBeGreaterThanOrEqual(7);
      });
    }
    // Muted rows/hover fills: accent text there is secondary; 4.5:1 is the floor.
    it(`${id}: primary-on-dark on dark muted meets 4.5:1`, () => {
      expect(hexContrast(onDark(id), darkToken('--color-muted-bg'))).toBeGreaterThanOrEqual(4.5);
    });
  }

  for (const tone of ['success', 'warning', 'caution', 'danger', 'info', 'neutral', 'violet', 'indigo', 'teal']) {
    it(`--status-${tone}-fg on its dark -bg meets 4.5:1`, () => {
      expect(hexContrast(darkToken(`--status-${tone}-fg`), darkToken(`--status-${tone}-bg`))).toBeGreaterThanOrEqual(4.5);
    });
    it(`--status-${tone}-fg on dark cards meets 4.5:1`, () => {
      expect(hexContrast(darkToken(`--status-${tone}-fg`), darkToken('--color-surface-raised'))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('white text on the non-flipping status solids meets 4.5:1', () => {
    for (const tone of ['success', 'info']) expect(contrast('--color-white', `--status-${tone}-solid`), tone).toBeGreaterThanOrEqual(4.5);
  });
  it('light status fg on light bg stays ≥4.5:1 (codemod targets)', () => {
    for (const tone of ['success', 'warning', 'caution', 'danger', 'info']) {
      expect(contrast(`--status-${tone}-fg`, `--status-${tone}-bg`), tone).toBeGreaterThanOrEqual(4.5);
      expect(contrast(`--status-${tone}-fg`, '--color-surface-raised'), tone).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('sixth status tone (muted) — command center pills', () => {
  it('muted text meets 4.5:1 on its own bg and on cards, light and dark', () => {
    expect(contrast('--status-muted-fg', '--status-muted-bg')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('--status-muted-fg', '--color-surface-raised')).toBeGreaterThanOrEqual(4.5);
    expect(hexContrast(darkToken('--status-muted-fg'), darkToken('--status-muted-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(hexContrast(darkToken('--status-muted-fg'), darkToken('--color-surface-raised'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('disabled and focus tokens', () => {
  const lightSurfaces = ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-disabled-bg'];
  for (const bg of lightSurfaces) {
    it(`disabled text on ${bg} meets 4.5:1 (light)`, () => expect(contrast('--color-disabled-fg', bg)).toBeGreaterThanOrEqual(4.5));
    it(`focus ring on ${bg} meets 3:1 (light)`, () => expect(contrast('--color-focus', bg)).toBeGreaterThanOrEqual(3));
  }
  it('disabled text stays quieter than caption text', () => {
    expect(contrast('--color-disabled-fg', '--color-surface-raised')).toBeLessThan(contrast('--color-neutral-500', '--color-surface-raised'));
  });
  it('chrome focus ring meets 3:1 on the sidebar', () => expect(contrast('--color-focus-chrome', '--color-chrome')).toBeGreaterThanOrEqual(3));
  const darkContrast = (fg: string, bg: string) => hexContrast(darkToken(fg), darkToken(bg));
  for (const bg of [...lightSurfaces, '--color-surface-overlay']) {
    it(`disabled text on ${bg} meets 4.5:1 (dark)`, () => expect(darkContrast('--color-disabled-fg', bg)).toBeGreaterThanOrEqual(4.5));
    it(`focus ring on ${bg} meets 3:1 (dark)`, () => expect(darkContrast('--color-focus', bg)).toBeGreaterThanOrEqual(3));
  }
  it('disabled text stays quieter than caption text (dark)', () =>
    expect(darkContrast('--color-disabled-fg', '--color-surface-raised')).toBeLessThan(darkContrast('--color-neutral-500', '--color-surface-raised')));
  it('chrome focus ring meets 3:1 on the unchanged sidebar (dark)', () => expect(hexContrast(darkToken('--color-focus-chrome'), token('--color-chrome'))).toBeGreaterThanOrEqual(3));
});
