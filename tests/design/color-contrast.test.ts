import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../src/lib/theme/palettes';

const css = readFileSync('src/app/globals.css', 'utf8');
function token(name: string): string {
  const value = css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  if (!value) throw new Error(`Missing color token ${name}`);
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  return alias ? token(alias[1]) : value;
}
function luminance(hex: string): number {
  const rgb = hex.replace('#', '').match(/.{2}/g)!.map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(fg: string, bg: string): number {
  const a = luminance(token(fg));
  const b = luminance(token(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('FleetOps enhanced text contrast', () => {
  for (const fg of ['--color-charcoal', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600', '--color-gb-ink-soft']) {
    for (const bg of ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-primary-50', '--color-primary-100']) {
      it(`${fg} on ${bg} meets 7:1`, () => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(7);
      });
    }
  }
  it('keeps gold legible on charcoal', () => {
    expect(contrast('--color-primary', '--color-charcoal')).toBeGreaterThanOrEqual(7);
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
  const ink = ['--color-charcoal', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600'];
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

  it('accent text on charcoal surfaces uses --color-primary-on-dark', () => {
    for (const file of [
      'src/components/layout/Sidebar.tsx',
      'src/app/(dashboard)/management-dashboard/_components/TvMode.tsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).toContain('text-[var(--color-primary-on-dark)]');
    }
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

  it('.dashboard-shell charcoal-surface rules use --color-primary-on-dark', () => {
    const rules = [...css.matchAll(/(\.dashboard-shell[^{]*)\{([^}]*)\}/g)];
    for (const selector of ['.nav-link[aria-current="page"] svg', ':focus-visible']) {
      const rule = rules.find((m) => m[1].includes(selector));
      expect(rule, selector).toBeTruthy();
      expect(rule![2], selector).toContain('--color-primary-on-dark');
      expect(rule![2], selector).not.toContain('var(--color-primary)');
    }
  });

  it('charcoal icon tiles use --color-primary-on-dark', () => {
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
const CHARCOAL_TEXT = new Set(['text-charcoal', 'text-[var(--color-charcoal)]']);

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
