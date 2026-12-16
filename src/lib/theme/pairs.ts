import type { ThemeId } from './recipes';
import type { ResolvedMode } from './resolve';
import type { DsToken } from './tokens';

export type Background = string | { mix: [Background, number, Background] };

interface MixWeights {
  calendar: number;
  subtle: number;
  billing: Record<'success' | 'warning' | 'danger' | 'info' | 'neutral', number>;
  danger: number;
}

export interface ContrastPair {
  label: string;
  fg: string;
  bg: Background;
  min: number;
}

export function contrastPairs(
  tokens: Record<DsToken, string>, mode: ResolvedMode, id: ThemeId, weights: MixWeights,
): ContrastPair[] {
  const pairs: ContrastPair[] = [];
  function check(fg: DsToken, bg: DsToken, min: number) {
    pairs.push({ label: `${fg} on ${bg}`, fg: tokens[fg], bg: tokens[bg], min });
  }

  function mixed(fg: DsToken, state: string, bg: Background) {
    pairs.push({ label: fg + ' on ' + state, fg: tokens[fg], bg, min: 4.5 });
  }

  // The charcoal dark alias preserves fractional channels in the inner mix.
  const accent = tokens['--ds-accent'];
  const subtle: Background = id === 'charcoal' && mode === 'dark'
    ? { mix: [accent, weights.subtle, tokens['--ds-surface']] }
    : tokens['--ds-accent-subtle'];
  for (const ink of ['--ds-accent-text', '--ds-text-tertiary'] as const) {
    mixed(ink, 'selected day hover', { mix: [accent, weights.calendar, subtle] });
  }
  for (const tone of ['success', 'warning', 'danger', 'info', 'neutral'] as const) {
    const ink = `--ds-status-${tone}-text` as const;
    mixed(ink, 'billing action hover', { mix: [tokens[`--ds-status-${tone}-bg`], weights.billing[tone], tokens[ink]] });
  }
  mixed('--ds-status-danger-text', 'danger button press', {
    mix: [tokens['--ds-status-danger-bg'], weights.danger, tokens['--ds-tone-danger']],
  });

  const surfaces = ['--ds-bg-page', '--ds-surface', '--ds-surface-subtle'] as const;
  const rows = [...surfaces, '--ds-surface-hover'] as const;
  for (const bg of [...rows, '--ds-surface-overlay'] as const) {
    for (const fg of [
      '--ds-text-primary', '--ds-text-secondary', '--ds-text-tertiary',
      '--ds-accent-text', '--ds-accent-strong', '--ds-link',
      '--ds-slate-500', '--ds-slate-600', '--ds-slate-700',
    ] as const) check(fg, bg, 7);
    check('--ds-label-text', bg, 4.5);
    check('--ds-section-text', bg, 4.5);
  }
  for (const bg of ['--ds-table-stripe', '--ds-glass'] as const) {
    for (const fg of ['--ds-text-primary', '--ds-text-secondary', '--ds-text-tertiary'] as const) check(fg, bg, 4.5);
  }
  for (const bg of [...rows, '--ds-surface-disabled'] as const) check('--ds-text-disabled', bg, 4.5);
  check('--ds-text-inverse', '--ds-surface-inverse', 7);
  check('--ds-text-inverse', '--ds-surface-inverse-hover', 7);
  for (const bg of ['--ds-accent', '--ds-accent-hover', '--ds-accent-fill'] as const) check('--ds-on-accent', bg, 4.5);

  check('--ds-accent-text', '--ds-accent-pastel', 4.5);
  check('--ds-accent-text', '--ds-accent-pastel-hover', 4.5);

  for (const bg of surfaces) check('--ds-focus', bg, 3);
  for (const area of ['chrome', 'header'] as const) {
    check(`--ds-${area}-focus`, `--ds-${area}-bg`, 3);
    check(`--ds-${area}-text`, `--ds-${area}-bg`, 7);
    check(`--ds-${area}-text-secondary`, `--ds-${area}-bg`, 4.5);
  }
  check('--ds-chrome-mark', '--ds-chrome-bg', 4.5);
  check('--ds-chrome-text-muted', '--ds-chrome-bg', 4.5);
  check('--ds-chrome-text-faint', '--ds-chrome-bg', 4.5);
  check('--ds-chrome-active-text', '--ds-chrome-active-bg', 4.5);

  const solids = ['info', 'success', 'warning', 'danger'] as const;
  for (const tone of [...solids, 'neutral', 'muted', 'caution', 'violet', 'indigo', 'teal'] as const) {
    check(`--ds-status-${tone}-text`, `--ds-status-${tone}-bg`, tone === 'neutral' ? 7 : 4.5);
    check(`--ds-status-${tone}-text`, '--ds-surface', 4.5);
  }
  for (const tone of solids) check('--ds-on-solid', `--ds-status-${tone}-solid`, 4.5);
  for (const series of [1, 2, 3, 4, 5, 6] as const) check(`--ds-chart-${series}`, '--ds-surface', 3);
  if (mode === 'light') {
    for (const bg of rows) check('--ds-switch-off', bg, 3);
  }
  check('--ds-on-solid', '--ds-switch-off', 3);
  check('--ds-border-strong', '--ds-surface', 1.3);
  return pairs;
}
