import { contrast, hex, mix, oklch, reach, toOklch, type Rgb } from './color';
import type { ThemeRecipe } from './recipes';
import type { DsToken } from './tokens';

export type ResolvedMode = 'light' | 'dark';

const white: Rgb = [255, 255, 255];
const charcoal: Rgb = [28, 28, 30];

/** Neutral ramp: step → OKLCH lightness. 0 is the brightest surface, 950 the darkest page. */
const NEUTRAL_L: Record<number, number> = {
  0: 0.993, 25: 0.982, 50: 0.968, 100: 0.948, 150: 0.928, 200: 0.903, 300: 0.85, 400: 0.72,
  500: 0.6, 600: 0.52, 700: 0.43, 800: 0.33, 850: 0.27, 900: 0.225, 925: 0.205, 950: 0.18
};

const neutral = (recipe: ThemeRecipe, step: number): Rgb => {
  const l = NEUTRAL_L[step];
  // Greys carry slightly more tint mid-ramp and in the darks than at paper white.
  const weight = l > 0.95 ? 0.85 : l < 0.3 ? 1.5 : 1.15;
  return oklch(l, recipe.neutral.c * weight, recipe.neutral.h);
};

const shadowColor = (recipe: ThemeRecipe, mode: ResolvedMode) =>
  mode === 'dark' ? '0, 0, 0' : oklch(0.22, recipe.neutral.c * 2, recipe.neutral.h).join(', ');

const elevationTokens = (recipe: ThemeRecipe, mode: ResolvedMode) => {
  const s = shadowColor(recipe, mode);
  const k = mode === 'dark' ? 3 : 1;
  const a = (alpha: number) => `rgba(${s}, ${Math.min(0.6, alpha * k).toFixed(3)})`;
  switch (recipe.elevation) {
    case 'flat':
      return {
        '--ds-shadow-card': 'none',
        '--ds-shadow-raised': `0 1px 2px ${a(0.05)}`,
        '--ds-shadow-overlay': `0 12px 32px -8px ${a(0.18)}, 0 2px 6px ${a(0.06)}`,
        '--ds-shadow-chrome': 'none'
      };
    case 'lifted':
      return {
        '--ds-shadow-card': `0 1px 2px ${a(0.05)}, 0 8px 20px -12px ${a(0.16)}`,
        '--ds-shadow-raised': `0 2px 4px ${a(0.06)}, 0 14px 28px -14px ${a(0.2)}`,
        '--ds-shadow-overlay': `0 18px 40px -12px ${a(0.24)}, 0 3px 8px ${a(0.08)}`,
        '--ds-shadow-chrome': `0 6px 24px -14px ${a(0.16)}`
      };
    default:
      return {
        '--ds-shadow-card': `0 1px 2px ${a(0.06)}`,
        '--ds-shadow-raised': `0 2px 8px ${a(0.08)}`,
        '--ds-shadow-overlay': `0 10px 28px ${a(0.14)}, 0 2px 6px ${a(0.06)}`,
        '--ds-shadow-chrome': `0 2px 8px ${a(0.08)}`
      };
  }
};

type Neutral = (step: number) => Rgb;

export function statusTokens(mode: ResolvedMode, surface: Rgb, n: Neutral) {
  const light = mode === 'light';
  const direction = light ? -1 : 1;
  function tint(h: number, k = 1) {
    const bg = light ? oklch(0.967, 0.028 * k, h) : oklch(0.29, 0.05 * k, h);
    const line = light ? oklch(0.88, 0.07 * k, h) : oklch(0.4, 0.08 * k, h);
    const seed = light ? oklch(0.5, 0.15 * k, h) : oklch(0.84, 0.1 * k, h);
    return { bg: hex(bg), border: hex(line), text: hex(reach(seed, [bg, surface], 4.6, direction)) };
  }

  function status(h: number, k = 1) {
    return {
      ...tint(h, k),
      dot: hex(light ? oklch(0.66, 0.16 * k, h) : oklch(0.74, 0.14 * k, h)),
      solid: hex(reach(oklch(0.52, 0.16 * k, h), [white], 4.6, -1)),
    };
  }

  const info = status(245, 0.45);
  const success = status(155);
  const warning = status(70);
  const danger = status(27);
  const caution = tint(50);
  const violet = tint(295);
  const indigo = tint(275);
  const teal = tint(185);
  const neutralBg = light ? n(100) : n(850);
  const mutedBg = light ? n(25) : n(900);
  return {
    '--ds-status-info-bg': info.bg,
    '--ds-status-info-border': info.border,
    '--ds-status-info-text': info.text,
    '--ds-status-info-dot': info.dot,
    '--ds-status-info-solid': info.solid,
    '--ds-status-success-bg': success.bg,
    '--ds-status-success-border': success.border,
    '--ds-status-success-text': success.text,
    '--ds-status-success-dot': success.dot,
    '--ds-status-success-solid': success.solid,
    '--ds-status-warning-bg': warning.bg,
    '--ds-status-warning-border': warning.border,
    '--ds-status-warning-text': warning.text,
    '--ds-status-warning-dot': warning.dot,
    '--ds-status-warning-solid': warning.solid,
    '--ds-status-danger-bg': danger.bg,
    '--ds-status-danger-border': danger.border,
    '--ds-status-danger-text': danger.text,
    '--ds-status-danger-dot': danger.dot,
    '--ds-status-danger-solid': danger.solid,
    '--ds-status-caution-bg': caution.bg,
    '--ds-status-caution-border': caution.border,
    '--ds-status-caution-text': caution.text,
    '--ds-status-violet-bg': violet.bg,
    '--ds-status-violet-border': violet.border,
    '--ds-status-violet-text': violet.text,
    '--ds-status-indigo-bg': indigo.bg,
    '--ds-status-indigo-border': indigo.border,
    '--ds-status-indigo-text': indigo.text,
    '--ds-status-teal-bg': teal.bg,
    '--ds-status-teal-border': teal.border,
    '--ds-status-teal-text': teal.text,
    '--ds-status-neutral-bg': hex(neutralBg),
    '--ds-status-neutral-border': hex(light ? n(200) : n(700)),
    '--ds-status-neutral-text': hex(reach(light ? n(800) : n(150), [neutralBg], 7, direction)),
    '--ds-status-neutral-dot': hex(light ? n(500) : n(400)),
    '--ds-status-muted-bg': hex(mutedBg),
    '--ds-status-muted-border': hex(light ? n(150) : n(800)),
    '--ds-status-muted-text': hex(reach(light ? n(600) : n(400), [mutedBg, surface], 4.6, direction)),
    '--ds-status-muted-dot': hex(light ? n(400) : n(500)),
  };
}

function surfaces(mode: ResolvedMode, n: Neutral) {
  const isLight = mode === 'light';
  const page = isLight ? n(50) : n(950);
  const surface = isLight ? n(0) : n(900);
  const subtle = isLight ? n(25) : n(925);
  const hover = isLight ? n(100) : n(850);
  const sunken = isLight ? n(100) : n(950);
  const textPrimary = isLight ? n(900) : n(25);
  const overlay = isLight ? surface : n(850);
  const textSurfaces = [page, surface, subtle, hover, overlay];
  return { page, surface, subtle, hover, sunken, textPrimary, overlay, textSurfaces };
}

/** Charcoal supplies the same ramp using its existing surfaces and inks. */
export function neutralDetails(mode: ResolvedMode, n: Neutral, textTertiary: Rgb, divider: Rgb) {
  const isLight = mode === 'light';
  const direction = isLight ? -1 : 1;
  const { page, surface, subtle, hover, sunken, textPrimary, textSurfaces } = surfaces(mode, n);
  // In light mode the track supplies the 3:1 edge. In dark mode the white handle does.
  const switchOffTint = mix(textPrimary, surface, 0.22);
  const switchOff = isLight ? reach(switchOffTint, [page, surface, subtle, hover], 3, -1) : switchOffTint;
  // Hover darkens the light track only while a labelled switch's ink label keeps 4.5:1 on it.
  let switchOffHover = isLight ? switchOff : mix(textPrimary, surface, 0.3);
  for (let step = 1; isLight && step <= 4; step += 1) {
    const { l, c, h } = toOklch(switchOff);
    const next = oklch(l - step * 0.01, c, h);
    if (contrast(textPrimary, next) < 4.6) break;
    switchOffHover = next;
  }

  // Slate 300 and 400 stay at border strength. Only 500 and above carry text.
  const ink = (step: number) => hex(reach(n(step), textSurfaces, 7, direction));
  return {
    '--ds-surface-hover': hex(hover),
    '--ds-surface-sunken': hex(sunken),
    '--ds-switch-off': hex(switchOff),
    '--ds-switch-off-hover': hex(switchOffHover),
    '--ds-chart-grid': hex(divider),
    '--ds-chart-axis': hex(textTertiary),
    '--ds-slate-50': hex(subtle),
    '--ds-slate-100': hex(hover),
    '--ds-slate-200': hex(isLight ? n(200) : n(800)),
    '--ds-slate-300': hex(isLight ? n(300) : n(700)),
    '--ds-slate-400': hex(isLight ? n(400) : n(500)),
    '--ds-slate-500': ink(isLight ? 600 : 400),
    '--ds-slate-600': ink(isLight ? 700 : 300),
    '--ds-slate-700': ink(isLight ? 800 : 200),
    '--ds-slate-800': ink(isLight ? 850 : 100),
    '--ds-slate-900': ink(isLight ? 900 : 25),
  };
}

export function darkChromeText(bg: Rgb, hue: { h: number; c: number }) {
  const onDark = (l: number) => oklch(l, Math.min(hue.c * 0.35, 0.02), hue.h);
  return {
    '--ds-chrome-text': hex(onDark(0.95)),
    '--ds-chrome-text-secondary': hex(reach(onDark(0.85), [bg], 7, 1)),
    '--ds-chrome-text-muted': hex(reach(onDark(0.76), [bg], 5.5, 1)),
    '--ds-chrome-text-faint': hex(reach(onDark(0.66), [bg], 4.6, 1)),
  };
}

export function resolveTheme(recipe: ThemeRecipe, mode: ResolvedMode): {
  tokens: Record<DsToken, string>;
  chrome: 'light' | 'dark';
} {
  const n = (step: number) => neutral(recipe, step);
  const isLight = mode === 'light';
  const { page, surface, subtle, hover, sunken, textPrimary, overlay, textSurfaces } = surfaces(mode, n);
  const border = isLight ? n(200) : n(800);
  const borderStrong = isLight ? n(300) : n(700);
  const divider = isLight ? n(150) : n(850);
  const direction = isLight ? -1 : 1;
  const textSecondary = reach(isLight ? n(700) : n(300), textSurfaces, 7, direction);
  const textTertiary = reach(isLight ? n(600) : n(400), textSurfaces, 7, direction);
  const textDisabled = reach(isLight ? n(400) : n(600), textSurfaces, 4.6, direction);

  // Accent
  const seed = toOklch(recipe.accent);
  const fill = isLight ? recipe.accent : oklch(Math.max(seed.l, 0.74), Math.min(seed.c, 0.15), seed.h);
  const fillLch = toOklch(fill);
  const fillHover = oklch(fillLch.l + (isLight ? -0.06 : 0.05), fillLch.c, seed.h);
  const accentText = reach(fill, textSurfaces, 7, direction);
  const accentStrong = reach(accentText, [page, surface, subtle], 9, direction);
  const accentSubtle = isLight
    ? reach(oklch(0.945, Math.min(seed.c * 0.4, 0.045), seed.h), [textPrimary, textSecondary, textTertiary, accentText], 7, 1)
    : oklch(0.32, Math.min(seed.c * 0.45, 0.06), seed.h);
  const accentWash = isLight ? oklch(0.975, Math.min(seed.c * 0.22, 0.025), seed.h) : oklch(0.255, Math.min(seed.c * 0.3, 0.04), seed.h);
  const accentLine = isLight ? oklch(0.84, Math.min(seed.c * 0.6, 0.08), seed.h) : oklch(0.45, Math.min(seed.c * 0.6, 0.08), seed.h);
  const onAccent = contrast(white, fill) >= 4.5 ? white : n(950);
  const onAccentFill = contrast(onAccent, fill) >= 4.5 ? fill : reach(fill, [onAccent], 4.5, onAccent === white ? -1 : 1);

  // Chrome
  let chromeBg: Rgb;
  let chromeIsDark: boolean;
  if (!isLight) {
    chromeIsDark = true;
    chromeBg = typeof recipe.chrome === 'object'
      ? oklch(Math.min(recipe.chrome.l, 0.2), recipe.chrome.c * 0.8, recipe.chrome.h)
      : oklch(0.16, recipe.neutral.c * 1.4, recipe.neutral.h);
  } else if (typeof recipe.chrome === 'object') {
    chromeIsDark = true;
    chromeBg = oklch(recipe.chrome.l, recipe.chrome.c, recipe.chrome.h);
  } else {
    chromeIsDark = false;
    if (recipe.chrome === 'paper') chromeBg = surface;
    else if (recipe.chrome === 'desk') chromeBg = oklch(0.955, recipe.neutral.c * 1.1, recipe.neutral.h);
    else chromeBg = oklch(0.958, recipe.neutral.c * 1.6, recipe.neutral.h);
  }
  const chromeHue = typeof recipe.chrome === 'object' ? recipe.chrome : recipe.neutral;
  const chromeInk = chromeIsDark ? darkChromeText(chromeBg, chromeHue) : {
    '--ds-chrome-text': hex(n(900)),
    '--ds-chrome-text-secondary': hex(reach(n(800), [chromeBg], 7, -1)),
    '--ds-chrome-text-muted': hex(reach(n(600), [chromeBg], 5.5, -1)),
    '--ds-chrome-text-faint': hex(reach(n(500), [chromeBg], 4.6, -1)),
  };
  const chromeActiveBg = chromeIsDark ? mix(white, chromeBg, 0.1) : recipe.chrome === 'desk' ? surface : accentSubtle;
  const chromeActiveText = chromeIsDark ? white : reach(accentText, [chromeActiveBg], 4.6, -1);
  // The tenant name uses this mark as small text on the sidebar.
  const markSeed = chromeIsDark ? oklch(Math.max(seed.l, 0.74), Math.min(seed.c, 0.15), seed.h) : fill;
  const chromeMark = reach(markSeed, [chromeBg], 4.5, chromeIsDark ? 1 : -1);
  const chromeBorder = chromeIsDark ? mix(white, chromeBg, 0.1) : recipe.chrome === 'desk' && !recipe.chromeDivider ? chromeBg : border;
  const chromeHover = chromeIsDark ? mix(white, chromeBg, 0.06) : mix(n(950), chromeBg, 0.045);

  // Focus rings need 3:1 against surfaces and chrome.
  const focus = reach(isLight ? accentStrong : accentText, [page, surface, subtle], 3, direction);
  const chromeFocus = chromeIsDark ? reach(chromeMark, [chromeBg], 3, 1) : reach(focus, [chromeBg], 3, -1);

  // Charts
  const charts = recipe.chartHues.map((h, i) => {
    if (i === 0) {
      // Give near-grey accents a visible series colour in both modes.
      const darkSeries = seed.c >= 0.04 ? fill : oklch(0.62, 0.065, seed.h);
      return reach(isLight ? oklch(Math.min(seed.l, 0.6), Math.max(seed.c, 0.1), seed.h) : darkSeries, [surface], 3, direction);
    }
    const chroma = recipe.chartChroma?.[i] ?? 0.12;
    return reach(isLight ? oklch(0.58, chroma, h) : oklch(0.74, chroma * (0.11 / 0.12), h), [surface], 3, direction);
  });

  const paper = recipe.header === 'paper';
  const statuses = statusTokens(mode, surface, n);
  const tokens: Record<DsToken, string> = {
    ...neutralDetails(mode, n, textTertiary, divider),
    ...statuses,
    ...elevationTokens(recipe, mode),
    '--ds-bg-page': hex(page),
    '--ds-surface': hex(surface),
    '--ds-surface-subtle': hex(subtle),
    '--ds-surface-disabled': hex(hover),
    '--ds-surface-overlay': hex(overlay),
    '--ds-overlay-ring': hex(borderStrong),
    '--ds-surface-inverse-hover': hex(isLight ? n(800) : n(150)),
    '--ds-surface-inverse': hex(isLight ? n(900) : n(25)),
    '--ds-text-inverse': hex(isLight ? n(0) : n(950)),
    '--ds-border': hex(border),
    '--ds-border-strong': hex(borderStrong),
    '--ds-divider': hex(divider),
    '--ds-text-primary': hex(textPrimary),
    '--ds-text-secondary': hex(textSecondary),
    '--ds-text-tertiary': hex(textTertiary),
    '--ds-text-disabled': hex(textDisabled),
    '--ds-accent': hex(fill),
    '--ds-accent-hover': hex(fillHover),
    '--ds-accent-text': hex(accentText),
    '--ds-accent-strong': hex(accentStrong),
    '--ds-accent-subtle': hex(accentSubtle),
    '--ds-accent-wash': hex(accentWash),
    '--ds-accent-line': hex(accentLine),
    '--ds-accent-fill': hex(onAccentFill),
    '--ds-on-accent': hex(onAccent),
    '--ds-link': hex(accentText),
    '--ds-link-hover': hex(accentStrong),
    '--ds-focus': hex(focus),
    '--ds-chrome-focus': hex(chromeFocus),
    '--ds-chrome-bg': hex(chromeBg),
    ...chromeInk,
    '--ds-chrome-border': hex(chromeBorder),
    '--ds-chrome-hover': hex(chromeHover),
    '--ds-chrome-active-bg': hex(chromeActiveBg),
    '--ds-chrome-active-text': hex(chromeActiveText),
    '--ds-chrome-mark': hex(chromeMark),
    '--ds-shadow-rgb': shadowColor(recipe, mode),
    '--ds-scrim': isLight ? `rgba(${oklch(0.2, recipe.neutral.c, recipe.neutral.h).join(', ')}, 0.45)` : 'rgba(0, 0, 0, 0.62)',
    '--ds-radius-control': `${recipe.radius.control}px`,
    '--ds-radius-card': `${recipe.radius.card}px`,
    '--ds-font-display': recipe.displayFont,
    '--ds-row-height': `${recipe.rowHeight}px`,
    '--ds-on-solid': hex(white),

    '--ds-header-bg': hex(paper ? surface : chromeBg),
    '--ds-header-text': paper ? hex(textPrimary) : chromeInk['--ds-chrome-text'],
    '--ds-header-text-secondary': paper ? hex(textSecondary) : chromeInk['--ds-chrome-text-secondary'],
    '--ds-header-border': hex(paper ? border : chromeBorder),
    '--ds-header-hover': hex(paper ? subtle : chromeHover),
    '--ds-header-focus': hex(paper ? focus : chromeFocus),

    '--ds-accent-on-dark': hex(reach(fill, [charcoal], 7, 1)),
    '--ds-accent-grad-1': hex(fill),
    '--ds-accent-grad-2': hex(fillHover),
    '--ds-accent-pastel': hex(accentWash),
    '--ds-accent-pastel-hover': hex(accentSubtle),
    '--ds-accent-pastel-line': hex(accentLine),
    '--ds-command-bg': hex(surface),
    '--ds-command-text': hex(textSecondary),
    '--ds-command-hover': hex(hover),
    '--ds-command-active': hex(sunken),
    '--ds-command-active-text': hex(accentStrong),
    '--ds-band-bg': hex(surface),
    '--ds-band-text': hex(textPrimary),
    '--ds-band-text-muted': hex(textSecondary),
    '--ds-table-head-bg': hex(subtle),
    '--ds-table-head-text': hex(textSecondary),
    '--ds-table-head-border': hex(border),
    '--ds-subgrid-head-bg': hex(subtle),
    '--ds-subgrid-head-text': hex(textSecondary),
    '--ds-subgrid-head-border': hex(border),
    '--ds-subgrid-head-hover': hex(hover),
    '--ds-tone-success': statuses['--ds-status-success-solid'],
    '--ds-tone-warning': statuses['--ds-status-warning-solid'],
    '--ds-tone-danger': statuses['--ds-status-danger-solid'],
    '--ds-chart-1': hex(charts[0]),
    '--ds-chart-2': hex(charts[1]),
    '--ds-chart-3': hex(charts[2]),
    '--ds-chart-4': hex(charts[3]),
    '--ds-chart-5': hex(charts[4]),
    '--ds-chart-6': hex(charts[5]),

    '--ds-scroll-edge': `rgba(${shadowColor(recipe, mode)}, 0.10)`,
    '--ds-card-hover-border': `rgba(${fill.join(', ')}, 0.35)`,
    '--ds-card-hover-glow': `rgba(${fill.join(', ')}, 0.10)`,
    '--ds-pattern-line': `rgba(${fill.join(', ')}, 0.04)`,
    '--ds-skeleton-base': hex(isLight ? n(200) : n(850)),
    '--ds-skeleton-highlight': hex(isLight ? n(100) : n(800)),
    '--ds-glass': `rgba(${surface.join(', ')}, 0.8)`,
    '--ds-table-stripe': isLight ? `rgba(${page.join(', ')}, 0.55)` : `rgba(${textPrimary.join(', ')}, 0.03)`,
    '--ds-scrollbar-thumb': hex(borderStrong),
    '--ds-scrollbar-hover': hex(isLight ? n(500) : n(600)),
    '--ds-label-text': hex(textTertiary),
    '--ds-section-text': hex(textSecondary),
  };
  return { tokens, chrome: chromeIsDark ? 'dark' : 'light' };
}
