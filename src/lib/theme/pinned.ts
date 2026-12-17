import { hex, mix, parseHex, toOklch } from './color';
import { THEME_RECIPES, type ThemeId } from './recipes';
import { darkChromeText, neutralDetails, resolveTheme, statusTokens, type ResolvedMode } from './resolve';
import type { DsToken } from './tokens';

/** FleetOps aliases from the d40d46c4 baseline. Dark inherits unmodified light values. */
const light = {
  '--ds-accent': '#F5A623',
  '--ds-accent-hover': '#D48E1A',
  '--ds-accent-text': '#684300',
  '--ds-accent-strong': '#553600',
  '--ds-accent-on-dark': '#F5A623',
  '--ds-accent-grad-1': '#F6B243',
  '--ds-accent-grad-2': '#F7BC5B',
  '--ds-accent-wash': '#FAF7F4',
  '--ds-accent-subtle': '#FDEBC2',
  '--ds-accent-pastel': '#FDF0D5',
  '--ds-accent-pastel-hover': '#FBE3B3',
  '--ds-accent-pastel-line': '#F0D193',
  '--ds-on-accent': '#1C1C1E',

  '--ds-bg-page': '#F5F0EB',
  '--ds-surface': '#FFFFFF',
  '--ds-surface-overlay': '#FFFFFF',
  '--ds-overlay-ring': 'rgba(0, 0, 0, 0.04)',
  '--ds-surface-subtle': '#FCFAF7',
  '--ds-surface-inverse': '#1C1C1E',
  '--ds-surface-inverse-hover': '#334155',
  '--ds-border': '#E8E0D8',
  '--ds-text-primary': '#1C1C1E',
  '--ds-text-secondary': '#39465A',
  '--ds-text-tertiary': '#404E63',
  '--ds-text-inverse': '#FFFFFF',
  '--ds-slate-300': '#CBD5E1',
  '--ds-slate-400': '#94A3B8',
  '--ds-slate-700': '#334155',

  '--ds-surface-disabled': '#F5F0EB',
  '--ds-text-disabled': '#546275',
  '--ds-focus': '#1C1C1E',
  '--ds-chrome-focus': '#F5A623',

  '--ds-chrome-bg': '#1C1C1E',
  '--ds-chrome-hover': '#2A2A2C',
  '--ds-chrome-mark': '#F5A623',
  '--ds-chrome-text': '#FFFFFF',
  '--ds-chrome-text-secondary': '#CBD5E1',
  '--ds-chrome-border': '#404E63',

  '--ds-command-bg': '#FDFBF8',
  '--ds-command-text': '#4B4540',
  '--ds-command-hover': '#FDF3E1',
  '--ds-command-active': '#F9E8C8',

  '--ds-band-bg': '#FFFFFF',
  '--ds-band-text': '#1C1C1E',
  '--ds-band-text-muted': '#404E63',
  '--ds-table-head-bg': '#FBF1DE',
  '--ds-table-head-text': '#1C1C1E',
  '--ds-table-head-border': '#EAD7B0',
  '--ds-subgrid-head-bg': '#FCFAF7',
  '--ds-subgrid-head-text': '#404E63',
  '--ds-subgrid-head-border': '#E8E0D8',
  '--ds-subgrid-head-hover': '#F5F0EB',

  '--ds-tone-success': '#15803D',
  '--ds-tone-warning': '#92400E',
  '--ds-tone-danger': '#DC2626',

  '--ds-status-success-bg': '#D1FAE5',
  '--ds-status-success-text': '#047857',
  '--ds-status-success-border': '#A7F3D0',
  '--ds-status-success-solid': '#047857',
  '--ds-status-warning-bg': '#FEF3C7',
  '--ds-status-warning-text': '#92400E',
  '--ds-status-warning-border': '#FDE68A',
  '--ds-status-warning-solid': '#92400E',
  '--ds-status-caution-bg': '#FFEDD5',
  '--ds-status-caution-text': '#9A3412',
  '--ds-status-caution-border': '#FED7AA',
  '--ds-status-danger-bg': '#FEE2E2',
  '--ds-status-danger-text': '#B91C1C',
  '--ds-status-danger-border': '#FECACA',
  '--ds-status-danger-solid': '#DC2626',
  '--ds-status-info-bg': '#DBEAFE',
  '--ds-status-info-text': '#1D4ED8',
  '--ds-status-info-border': '#BFDBFE',
  '--ds-status-info-solid': '#1D4ED8',
  '--ds-status-neutral-bg': '#F5F0EB',
  '--ds-status-neutral-text': '#404E63',
  '--ds-status-muted-bg': '#F1F2F4',
  '--ds-status-muted-text': '#5B6472',
  '--ds-status-violet-bg': '#EDE9FE',
  '--ds-status-violet-text': '#6D28D9',
  '--ds-status-indigo-bg': '#E0E7FF',
  '--ds-status-indigo-text': '#4338CA',
  '--ds-status-teal-bg': '#CCFBF1',
  '--ds-status-teal-text': '#0F766E',

  '--ds-chart-1': '#B45309',
  '--ds-chart-2': '#1D4ED8',
  '--ds-chart-3': '#047857',
  '--ds-chart-4': '#7C3AED',
  '--ds-chart-5': '#0891B2',
  '--ds-chart-6': '#BE185D',

  '--ds-shadow-card': '0 1px 2px rgba(16, 24, 40, 0.05)',
  '--ds-shadow-raised': '0 4px 20px rgba(0,0,0,0.05)',
  '--ds-shadow-overlay': '0 20px 50px rgba(28,28,30,0.22)',
  '--ds-radius-control': '0.375rem',
  '--ds-radius-card': '0.5rem',

  '--ds-scroll-edge': 'rgba(28, 28, 30, 0.10)',
  '--ds-card-hover-border': 'rgba(245,166,35,0.35)',
  '--ds-card-hover-glow': 'rgba(245,166,35,0.10)',
  '--ds-pattern-line': 'rgba(245, 166, 35, 0.04)',
  '--ds-skeleton-base': '#e1e3ea',
  '--ds-skeleton-highlight': '#f0f1f5',
  '--ds-glass': 'rgba(255, 255, 255, 0.8)',
  '--ds-table-stripe': 'rgba(248, 248, 250, 0.55)',
  '--ds-scrollbar-thumb': '#c8cbd5',
  '--ds-scrollbar-hover': '#8e93a3',
  '--ds-label-text': 'oklch(0.45 0.01 260)',
  '--ds-section-text': 'oklch(0.35 0.01 260)',
} satisfies Partial<Record<DsToken, string>>;

// Resolve the three sRGB mixes before any contrast pair reads them.
const gold = parseHex(light['--ds-accent']);
const darkSurface = parseHex('#1A1B1E');
const darkWash = hex(mix(gold, darkSurface, 0.14));
const darkSubtle = hex(mix(gold, darkSurface, 0.24));
const darkStrong = hex(mix(gold, parseHex('#FFFFFF'), 0.8));
const dark = {
  ...light,
  '--ds-skeleton-base': '#26282C',
  '--ds-skeleton-highlight': '#303237',
  '--ds-glass': 'rgba(26, 27, 30, 0.8)',
  '--ds-table-stripe': 'rgba(255, 255, 255, 0.03)',
  '--ds-scrollbar-thumb': '#3A3D44',
  '--ds-scrollbar-hover': '#5A5F69',
  '--ds-label-text': '#B4BAC3',
  '--ds-section-text': '#C9CDD3',
  '--ds-accent-text': '#F5A623',
  '--ds-accent-strong': darkStrong,
  '--ds-accent-wash': darkWash,
  '--ds-accent-subtle': darkSubtle,
  // Match the resolver's wash/subtle pairing and dark accent line for gold.
  '--ds-accent-pastel': darkWash,
  '--ds-accent-pastel-hover': darkSubtle,
  '--ds-accent-pastel-line': '#704E1B',
  '--ds-bg-page': '#111214',
  '--ds-surface': hex(darkSurface),
  '--ds-surface-overlay': '#26282C',
  '--ds-overlay-ring': '#3A3D44',
  '--ds-surface-subtle': '#222327',
  '--ds-surface-inverse': '#ECEAE6',
  '--ds-surface-inverse-hover': '#D5D9DE',
  '--ds-border': '#33353A',
  '--ds-text-primary': '#ECEAE6',
  '--ds-text-secondary': '#C9CDD3',
  '--ds-text-tertiary': '#B4BAC3',
  '--ds-text-inverse': '#111214',
  '--ds-slate-700': '#D5D9DE',
  '--ds-surface-disabled': '#222327',
  '--ds-text-disabled': '#8B93A1',
  '--ds-focus': '#ECEAE6',
  '--ds-command-bg': '#1A1B1E',
  '--ds-command-text': '#C9CDD3',
  '--ds-command-hover': '#222327',
  '--ds-command-active': '#111214',
  '--ds-band-bg': '#1A1B1E',
  '--ds-band-text': '#ECEAE6',
  '--ds-band-text-muted': '#B4BAC3',
  '--ds-table-head-bg': '#222327',
  '--ds-table-head-text': '#C9CDD3',
  '--ds-table-head-border': '#33353A',
  '--ds-subgrid-head-bg': '#222327',
  '--ds-subgrid-head-text': '#B4BAC3',
  '--ds-subgrid-head-border': '#33353A',
  '--ds-subgrid-head-hover': '#111214',
  '--ds-status-success-bg': '#0F2E22',
  '--ds-status-success-text': '#6EE7B7',
  '--ds-status-success-border': '#1F5A44',
  '--ds-status-warning-bg': '#3A2A0C',
  '--ds-status-warning-text': '#FCD34D',
  '--ds-status-warning-border': '#6B4E14',
  '--ds-status-caution-bg': '#3A1E0C',
  '--ds-status-caution-text': '#FDBA74',
  '--ds-status-caution-border': '#7A3A14',
  '--ds-status-danger-bg': '#3B1518',
  '--ds-status-danger-text': '#FCA5A5',
  '--ds-status-danger-border': '#7A2A2E',
  '--ds-status-info-bg': '#10264A',
  '--ds-status-info-text': '#93C5FD',
  '--ds-status-info-border': '#22457A',
  '--ds-status-neutral-bg': '#222327',
  '--ds-status-neutral-text': '#B4BAC3',
  '--ds-status-muted-bg': '#1E1F23',
  '--ds-status-muted-text': '#A1A8B3',
  '--ds-status-violet-bg': '#2A1F4A',
  '--ds-status-violet-text': '#C4B5FD',
  '--ds-status-indigo-bg': '#1F2350',
  '--ds-status-indigo-text': '#A5B4FC',
  '--ds-status-teal-bg': '#0E302C',
  '--ds-status-teal-text': '#5EEAD4',
  '--ds-chart-2': '#60A5FA',
  '--ds-chart-4': '#A78BFA',
  '--ds-chart-6': '#F472B6',
  '--ds-shadow-card': '0 1px 2px rgba(0, 0, 0, 0.35)',
  '--ds-shadow-raised': '0 4px 16px rgba(0, 0, 0, 0.4)',
  '--ds-shadow-overlay': '0 20px 50px rgba(0, 0, 0, 0.6)',
};

/** Match each CRM neutral step to the corresponding FleetOps surface, line or text. */
function pin(values: typeof light, mode: ResolvedMode): Record<DsToken, string> {
  const isLight = mode === 'light';
  const surface = parseHex(values['--ds-surface']);
  const chrome = parseHex(values['--ds-chrome-bg']);
  const border = values['--ds-border'];
  const steps: Record<number, string> = isLight ? {
    0: values['--ds-surface'], 25: values['--ds-surface-subtle'], 50: values['--ds-bg-page'],
    100: values['--ds-bg-page'], 150: border, 200: border,
    300: values['--ds-slate-300'], 400: values['--ds-slate-400'], 500: values['--ds-text-disabled'],
    600: values['--ds-text-tertiary'], 700: values['--ds-text-secondary'], 800: values['--ds-slate-700'],
    850: values['--ds-chrome-hover'], 900: values['--ds-text-primary'], 950: '#0F0F10',
  } : {
    25: values['--ds-text-primary'], 100: values['--ds-surface-inverse'], 150: values['--ds-slate-700'],
    200: values['--ds-slate-700'], 300: values['--ds-text-secondary'], 400: values['--ds-text-tertiary'],
    500: values['--ds-text-disabled'], 700: values['--ds-overlay-ring'], 800: border,
    850: values['--ds-surface-overlay'], 900: values['--ds-surface'], 925: values['--ds-surface-subtle'],
    950: values['--ds-bg-page'],
  };
  const n = (step: number) => parseHex(steps[step]);

  return {
    ...neutralDetails(mode, n, parseHex(values['--ds-text-tertiary']), parseHex(border)),
    ...darkChromeText(chrome, toOklch(chrome)),
    ...statusTokens(mode, surface, n),
    ...values,
    '--ds-accent-line': values['--ds-accent-pastel-line'],
    '--ds-accent-fill': values['--ds-accent'],
    '--ds-link': values['--ds-accent-text'],
    '--ds-link-hover': values['--ds-accent-strong'],
    '--ds-command-active-text': values['--ds-accent-strong'],
    '--ds-on-solid': '#FFFFFF',
    '--ds-divider': border,
    '--ds-border-strong': hex(mix(parseHex(values['--ds-slate-400']), surface, 0.45)),
    '--ds-chrome-active-bg': values['--ds-chrome-hover'],
    '--ds-chrome-active-text': values['--ds-chrome-text'],
    '--ds-header-bg': values['--ds-surface'],
    '--ds-header-text': values['--ds-text-primary'],
    '--ds-header-text-secondary': values['--ds-text-secondary'],
    '--ds-header-border': border,
    '--ds-header-hover': values['--ds-surface-subtle'],
    '--ds-header-focus': values['--ds-focus'],
    '--ds-shadow-chrome': 'none',
    '--ds-shadow-rgb': isLight ? '28, 28, 30' : '0, 0, 0',
    '--ds-scrim': isLight ? 'rgba(28, 28, 30, 0.45)' : 'rgba(0, 0, 0, 0.62)',
    '--ds-font-display': 'var(--font-sans)',
    // Measured single-line text-sm kit cell with py-2, excluding dividers.
    '--ds-row-height': '34.5625px',
  };
}

export const CHARCOAL_LIGHT: Readonly<Record<DsToken, string>> = pin(light, 'light');
export const CHARCOAL_DARK: Readonly<Record<DsToken, string>> = pin(dark, 'dark');

export function resolvedLooks(): {
  id: ThemeId;
  mode: ResolvedMode;
  tokens: Record<DsToken, string>;
  chrome: 'light' | 'dark';
}[] {
  return [
    { id: 'charcoal', mode: 'light', tokens: CHARCOAL_LIGHT, chrome: 'dark' },
    { id: 'charcoal', mode: 'dark', tokens: CHARCOAL_DARK, chrome: 'dark' },
    ...THEME_RECIPES.flatMap((recipe) =>
      (['light', 'dark'] as const).map((mode) => ({ id: recipe.id, mode, ...resolveTheme(recipe, mode) })),
    ),
  ];
}
