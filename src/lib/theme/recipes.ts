import type { Rgb } from './color';
import type { ResolvedMode } from './resolve';

export const THEME_IDS = ['charcoal', 'materialist', 'vault', 'pink', 'flint', 'mineral', 'plum'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME_ID: ThemeId = 'charcoal';

export function isThemeId(value: unknown): value is ThemeId {
  return THEME_IDS.some((id) => id === value);
}

type Series = readonly [number, number, number, number, number, number];

export interface ThemeRecipe {
  id: ThemeId;
  accent: Rgb;
  neutral: { h: number; c: number };
  chrome: 'paper' | 'desk' | 'tinted' | { l: number; c: number; h: number };
  chromeDivider?: boolean;
  header: 'chrome' | 'paper';
  radius: { control: number; card: number };
  elevation: 'flat' | 'soft' | 'lifted';
  displayFont: string;
  chartHues: Series;
  chartChroma?: Series;
  rowHeight: number;
}

export const THEME_RECIPES: readonly ThemeRecipe[] = [
  {
    id: 'materialist',
    accent: [176, 141, 87],
    neutral: { h: 78, c: 0.014 },
    chrome: 'tinted',
    header: 'chrome',
    radius: { control: 6, card: 10 },
    elevation: 'lifted',
    displayFont: 'var(--font-fraunces), "Iowan Old Style", Georgia, serif',
    chartHues: [72, 40, 135, 240, 15, 190],
    chartChroma: [0.12, 0.12, 0.12, 0.06, 0.09, 0.12],
    rowHeight: 44,
  },
  {
    id: 'vault',
    accent: [22, 122, 84],
    neutral: { h: 130, c: 0.012 },
    chrome: { l: 0.27, c: 0.045, h: 165 },
    header: 'chrome',
    radius: { control: 8, card: 10 },
    elevation: 'soft',
    displayFont: 'var(--font-sans)',
    chartHues: [160, 75, 220, 35, 300, 120],
    rowHeight: 44,
  },
  {
    id: 'pink',
    accent: [219, 39, 119],
    neutral: { h: 355, c: 0.014 },
    chrome: 'tinted',
    header: 'chrome',
    radius: { control: 8, card: 14 },
    elevation: 'lifted',
    displayFont: 'var(--font-sans)',
    chartHues: [355, 310, 30, 195, 275, 75],
    rowHeight: 44,
  },
  {
    id: 'flint',
    accent: [60, 66, 73],
    neutral: { h: 240, c: 0.003 },
    chrome: 'desk',
    chromeDivider: true,
    header: 'chrome',
    radius: { control: 3, card: 4 },
    elevation: 'flat',
    displayFont: 'var(--font-sans)',
    chartHues: [252, 92, 260, 195, 322, 150],
    chartChroma: [0.12, 0.14, 0.14, 0.1, 0.12, 0.065],
    rowHeight: 40,
  },
  {
    id: 'mineral',
    accent: [12, 116, 124],
    neutral: { h: 205, c: 0.007 },
    chrome: 'paper',
    header: 'chrome',
    radius: { control: 6, card: 8 },
    elevation: 'flat',
    displayFont: 'var(--font-sans)',
    chartHues: [204, 92, 292, 250, 350, 150],
    chartChroma: [0.12, 0.14, 0.13, 0.1, 0.13, 0.065],
    rowHeight: 44,
  },
  {
    id: 'plum',
    accent: [124, 58, 134],
    neutral: { h: 305, c: 0.006 },
    chrome: { l: 0.255, c: 0.044, h: 318 },
    header: 'chrome',
    radius: { control: 8, card: 12 },
    elevation: 'lifted',
    displayFont: 'var(--font-sans)',
    chartHues: [322, 84, 260, 198, 32, 78],
    chartChroma: [0.12, 0.14, 0.14, 0.10, 0.13, 0.03],
    rowHeight: 44,
  },
];

export function themeChrome(id: ThemeId, mode: ResolvedMode): 'light' | 'dark' {
  if (mode === 'dark' || id === 'charcoal') return 'dark';
  const recipe = THEME_RECIPES.find((entry) => entry.id === id);
  return typeof recipe?.chrome === 'object' ? 'dark' : 'light';
}

export const THEMES: readonly {
  id: ThemeId;
  label: string;
  summary: string;
  special?: true;
  desktopOnly?: true;
}[] = [
  { id: 'charcoal', label: 'Goldbell charcoal', summary: 'Charcoal sidebar, white header, gold accent' },
  { id: 'materialist', label: 'Materialist brass', summary: 'Ivory paper, warm stone chrome, brass accent, serif figures' },
  { id: 'vault', label: 'Vault green', summary: 'Vault-green chrome, sage ivory, green accent' },
  { id: 'pink', label: 'Blush pink', summary: 'Rose paper, blush chrome, rounded shapes, pink accent' },
  { id: 'flint', label: 'Flint ink', summary: 'Neutral stone desk, flint-ink accent, sharp corners, compact rows' },
  { id: 'mineral', label: 'Mineral teal', summary: 'Cool mist paper, paper chrome, deep petrol-teal accent' },
  { id: 'plum', label: 'Dusk plum', summary: 'Aubergine chrome, crisp alabaster paper, muted plum accent' },
];
