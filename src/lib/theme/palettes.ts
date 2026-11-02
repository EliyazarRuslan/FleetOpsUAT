/**
 * Colour palettes a user can pick in the top-bar theme picker. Ids map 1:1 to
 * `:root[data-palette="<id>"]` blocks in src/app/palettes.css; `paper-gold`
 * has no block — it is the default @theme in globals.css.
 */
export const PALETTES = [
  { id: 'paper-gold', name: 'Paper gold' },
  { id: 'graphite', name: 'Graphite' },
  { id: 'copper-sand', name: 'Copper sand' },
  { id: 'teal-slate', name: 'Teal slate' },
  { id: 'royal-indigo', name: 'Royal indigo' },
  { id: 'ruby-wine', name: 'Ruby wine' },
  { id: 'sunset-amber', name: 'Sunset amber' },
  { id: 'midnight-navy', name: 'Midnight navy' },
  { id: 'sage-olive', name: 'Sage olive' },
  { id: 'rose-gold', name: 'Rose gold' },
  { id: 'clear-sky', name: 'Clear sky' },
  { id: 'deep-forest', name: 'Deep forest' },
] as const;

export type PaletteId = (typeof PALETTES)[number]['id'];

export const PALETTE_IDS = PALETTES.map((p) => p.id) as [PaletteId, ...PaletteId[]];

export const DEFAULT_PALETTE: PaletteId = 'paper-gold';

const PALETTE_NAMES = Object.fromEntries(PALETTES.map((p) => [p.id, p.name])) as Record<PaletteId, string>;

export function paletteName(id: PaletteId): string {
  return PALETTE_NAMES[id];
}
