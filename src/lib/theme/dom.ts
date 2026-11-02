import { DEFAULT_PALETTE, type PaletteId } from './palettes';

/**
 * Palette lives on <html> so body-level portals (dialogs, toasts) inherit it.
 * The default palette is "no attribute" — the base @theme.
 */
export function applyPalette(id: PaletteId): void {
  const root = document.documentElement;
  if (id === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = id;
}

export function clearPalette(): void {
  delete document.documentElement.dataset.palette;
}
