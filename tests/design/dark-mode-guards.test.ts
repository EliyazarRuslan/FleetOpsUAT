import postcss from 'postcss';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { listSourceFiles } from './source-files';
import { resolveToken } from './resolve-token';
import { describe, expect, it } from 'vitest';

/**
 * Dark mode only works if dashboard UI routes colour through flipping tokens.
 * These scans keep the codemods from regressing. Scope: the authenticated
 * dashboard (src/app/(dashboard), src/components) minus the light-only field
 * surfaces (src/components/mobile, src/components/runner). See DESIGN_SYSTEM.md
 * §2 "Dark mode".
 */
const ROOTS = ['src/app/(dashboard)', 'src/components'];
const EXCLUDED = ['src/components/mobile', 'src/components/runner'];

function sourceFiles(dir: string): string[] {
  if (EXCLUDED.includes(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const FILES = ROOTS.flatMap(sourceFiles).map((file) => ({ file: relative('.', file), src: readFileSync(file, 'utf8') }));

function offenders(pattern: RegExp, allow: (file: string, match: string) => boolean = () => false): string[] {
  return FILES.flatMap(({ file, src }) =>
    [...src.matchAll(pattern)].filter((m) => !allow(file, m[0])).map((m) => `${file}: ${m[0]}`),
  );
}

// Utility prefix guard: a class token starts at a quote, whitespace, backtick or `:` (variant).
const START = String.raw`(?<![\w\[/-])(?:[\w-]+:)*`;
const END = String.raw`(?![\w-])`;

describe('dark-mode source guards (dashboard scope)', () => {
  it('scans a meaningful number of files', () => {
    expect(FILES.length).toBeGreaterThan(500);
  });

  it('text uses text-ink, not the charcoal surface token', () => {
    // The photo-lightbox button sits on a fixed-white circle over a photo.
    const allow = (file: string) => file.endsWith('/PhotoLightbox.tsx');
    expect(offenders(new RegExp(`${START}text-(?:charcoal|\\[var\\(--color-charcoal\\)\\]|neutral-(?:800|900))(?:/\\d+)?${END}`, 'g'), allow)).toEqual([]);
  });

  it('interactive borders/rings/outlines on charcoal use ink', () => {
    expect(offenders(new RegExp(`(?<![\\w\\[/-])(?:[\\w-]+:)+(?:border|ring|outline)-charcoal(?:/\\d+)?${END}`, 'g'))).toEqual([]);
  });

  it('surfaces use bg-surface-raised, not opaque bg-white', () => {
    // bg-white/NN translucency on charcoal/colour fills is allowed; always-white
    // surfaces (switch knobs, signature pad) use bg-[var(--color-white)].
    expect(offenders(new RegExp(`${START}bg-white(?!/)${END}`, 'g'))).toEqual([]);
  });

  it('card-matching halos and fade masks use surface-raised, not white', () => {
    expect(offenders(new RegExp(`${START}(?:from|ring)-white${END}`, 'g'))).toEqual([]);
    expect(offenders(/color-mix\(in_srgb,[^\s"'`]*,white\)/g)).toEqual([]);
  });

  it('light translucent white overlays use bg-surface-raised/NN', () => {
    const allow = (file: string) => file.endsWith('/PhotoLightbox.tsx');
    expect(offenders(new RegExp(`${START}bg-white/(?:[5-9]\\d)${END}`, 'g'), allow)).toEqual([]);
  });

  const HUES = 'red|rose|amber|yellow|orange|emerald|green|sky|blue|purple|violet|indigo|teal|pink|slate|gray';
  it('status pastel fills go through --status-*-bg/-border', () => {
    expect(offenders(new RegExp(`${START}bg-(?:${HUES})-(?:50|100|200)(?:/\\d+)?${END}`, 'g'))).toEqual([]);
  });
  it('status text goes through --status-*-fg', () => {
    expect(offenders(new RegExp(`${START}text-(?:(?:${HUES})-(?:500|600|700|800|900)|danger|warning|success|\\[var\\(--color-(?:danger|warning|success|gb-alert|gb-ok)\\)\\])(?:/\\d+)?${END}`, 'g'))).toEqual([]);
  });
  it('status borders go through --status-*-border', () => {
    expect(offenders(new RegExp(`${START}(?:border(?:-[trblxy])?|divide|outline)-(?:${HUES})-(?:100|200|300|400)(?:/\\d+)?${END}`, 'g'))).toEqual([]);
  });

  it('no hardcoded hex colours in Tailwind arbitrary classes', () => {
    expect(offenders(new RegExp(`${START}[a-z-]+-\\[#[0-9A-Fa-f]{3,8}\\]`, 'g'))).toEqual([]);
  });

  it('transparent signature PNGs and the damage diagram sit on fixed-white light-surface panels', () => {
    const files = [
      'src/app/(dashboard)/inspections/[id]/_components/SignaturesSection.tsx',
      'src/components/inspection/SignatureCanvas.tsx',
      'src/components/inspection/VehicleDiagram.tsx',
    ];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).toMatch(/light-surface[^"]*bg-\[var\(--color-white\)\]|bg-\[var\(--color-white\)\][^"]*light-surface/);
    }
    const sig = readFileSync('src/app/(dashboard)/inspections/[id]/_components/SignaturesSection.tsx', 'utf8');
    expect(sig).not.toMatch(/bg-neutral-50[^"]*">\s*<Image/);
  });

  describe('interactive charcoal controls use the inverse tokens', () => {
    const CHARCOAL_BG = String.raw`bg-(?:charcoal|\[var\(--color-charcoal\)\])(?![\w/-])`;
    it('no charcoal fill shares a literal with hover/disabled/file states (solid buttons)', () => {
      const literal = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g;
      const bad = FILES.flatMap(({ file, src }) =>
        (src.match(literal) ?? [])
          .filter((lit) => new RegExp(CHARCOAL_BG).test(lit) && /(?:^|\s|['"`])(?:hover|disabled|file):/.test(lit))
          .map((lit) => `${file}: ${lit.slice(0, 90)}`),
      );
      expect(bad).toEqual([]);
    });
    it('no ternary selects a charcoal fill (selected chips, toggles, tabs, own chat messages)', () => {
      // DashPanel's charcoal variant is a static dark feature panel, not a control.
      const allow = (file: string) => file.endsWith('management-dashboard/_components/DashPanel.tsx');
      expect(offenders(new RegExp(String.raw`\?\s*['"\`][^'"\`\n]*${CHARCOAL_BG}`, 'g'), allow)).toEqual([]);
    });
  });

  it('orange severity levels use --status-caution, distinct from amber warning', () => {
    // Production folded these severities into the shared status map (warning /
    // danger tones via StatusBadge); none may fall back to raw orange pastels,
    // and the caution tokens stay defined for the screens that still use them.
    for (const file of [
      'src/app/(dashboard)/inspections/[id]/_components/DamagesSection.tsx',
      'src/components/ai/AIAnomalies.tsx',
      'src/app/(dashboard)/replacements/_components/PoolStatsCards.tsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/(?:bg|text|border)-orange-\d/);
    }
    expect(resolveToken('--status-caution-bg', 'dark')).toBe('#3A1E0C');
  });

  it('menus, popovers and dialogs use the overlay surface with a visible edge', () => {
    const ringed = ['src/components/ui/Select.tsx', 'src/components/ui/MultiSelect.tsx', 'src/components/ui/StatusMenu.tsx', 'src/components/ui/Dialog.tsx'];
    for (const file of ringed) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).toContain('bg-surface-overlay');
      expect(src, file).toContain('ring-[var(--color-overlay-ring)]');
      expect(src, file).not.toContain('ring-black/[0.04]');
    }
    for (const file of ['src/components/layout/topbar/ThemePicker.tsx', 'src/components/layout/topbar/PageSearch.tsx']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/border-warm-border[^"']*bg-surface-overlay/);
    }
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css.match(/\.account-menu \{[^}]*\}/g)?.every((rule) => rule.includes('var(--color-surface-overlay)'))).toBe(true);
  });

  it('fills carrying white text use non-flipping --status-*-solid, never a flipping -fg', () => {
    const literal = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g;
    const bad = FILES.flatMap(({ file, src }) =>
      (src.match(literal) ?? [])
        .filter((lit) => /bg-\[var\(--status-\w+-fg\)\]/.test(lit) && /text-white/.test(lit))
        .map((lit) => `${file}: ${lit.slice(0, 90)}`),
    );
    expect(bad).toEqual([]);
    const mapIcons = readFileSync('src/components/traffic/map-icons.css', 'utf8');
    expect(mapIcons).not.toMatch(/background:\s*var\(--status-\w+-fg\)/);
    const dark = readFileSync('src/app/dark.css', 'utf8');
    expect(dark).not.toMatch(/--status-\w+-solid:/);
  });
});

describe('look boundaries', () => {
  const shell = /(?<![\w-])(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|divide|fill|stroke|from|via|to|accent|caret|decoration|shadow)-(?:focus-)?(?:chrome|header)(?:-[\w-]+)?(?![\w-])|var\(\s*--(?:ds|color)-(?:focus-)?(?:chrome|header)(?:-[\w-]+)?\s*[,)]/g;
  const attribute = new RegExp([
    /\bdata-(?:theme|palette|chrome)(?![\w-])/.source,
    /\bdata-\[(?:theme|palette|chrome)\b/.source,
    /\bdataset\s*\??\.\s*(?:theme|palette|chrome)\b/.source,
    /\bdataset\s*(?:\?\.\s*)?\[\s*['"`](?:theme|palette|chrome)['"`]\s*\]/.source,
    /\{[^{}]*\b(?:theme|palette|chrome)\b[^{}]*\}\s*=\s*[\w.?!]*\bdataset\b/.source,
  ].join('|'), 'g');
  const sources = listSourceFiles(['src'], ['.ts', '.tsx', '.css']).map((file) =>
    ({ file, src: readFileSync(file, 'utf8') }),
  );

  it('recognises shell variants, opacity modifiers and destructured dataset reads', () => {
    for (const token of ['bg-chrome/50', 'hover:!text-chrome-muted', 'md:bg-header', 'bg-chrome-active', 'text-header-muted',
      'border-header-border', 'border-b-header-border', 'outline-focus-chrome', 'var(--ds-header-focus, red)', 'bg-header-hover', 'ring-chrome-border', 'var(--ds-chrome-mark)', 'var( --ds-header-bg)']) {
      expect(token).toMatch(shell);
    }
    expect('const { theme: selected } = root.dataset').toMatch(attribute);
  });

  it('reserves shell utilities for layout components', () => {
    const hits = sources.filter(({ file }) => !file.startsWith('src/components/layout/'))
      .flatMap(({ file, src }) => {
        // Only the token declarations and shell selectors own these variables in CSS.
        if (file === 'src/app/globals.css' || file.startsWith('src/app/theme/')) {
          const css = postcss.parse(src);
          css.walkAtRules('theme', rule => { rule.remove(); });
          css.walkRules(/\.dashboard-(?:shell|header)\b/, rule => { rule.remove(); });
          if (file === 'src/app/theme/aliases.css') css.walkDecls('--chrome-divider', decl => { decl.remove(); });
          return [...css.toString().matchAll(shell)].map(([name]) => `${file}: ${name}`);
        }
        return [...src.matchAll(shell)].map(([name]) => `${file}: ${name}`);
      });
    expect(hits).toEqual([]);
  });

  function lookViolations({ file, src }: { file: string; src: string }) {
    if (/^src\/(?:lib\/theme|app\/theme|components\/providers)\//.test(file)) return [];
    return [...src.matchAll(attribute)].map(([name]) => `${file}: ${name}`);
  }

  it.each([
    '[data-chrome]', 'dataset.chrome', 'data-[chrome=dark]:block', "dataset['chrome']",
    '[data-theme]', '[data-palette]', 'dataset.theme', 'dataset.palette', "dataset?.['palette']",
    "getAttribute('data-theme')", 'getAttribute("data-palette")',
    'data-[theme=pink]:bg-white', 'group-data-[palette=blue]:flex',
    'in-data-[theme=vault]:hidden', 'peer-data-[theme=flint]:block',
  ])('restricts %s to the look owners', (src) => {
    for (const dir of ['src/lib/theme', 'src/app/theme', 'src/components/providers']) {
      expect(lookViolations({ file: dir + '/example.tsx', src })).toEqual([]);
    }
    for (const dir of ['src/components/layout', 'src/app/(dashboard)', 'src/lib/theme-extra']) {
      expect(lookViolations({ file: dir + '/example.tsx', src })).toHaveLength(1);
    }
  });

  it('ignores unrelated picker state', () => {
    expect('data-theme-panel dataset.themeSwapping').not.toMatch(attribute);
  });

  it('reserves theme and palette attributes for theme code and providers', () => {
    expect(sources.flatMap(lookViolations)).toEqual([]);
  });
});
