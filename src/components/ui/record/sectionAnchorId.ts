/** Deterministic anchor id from a section title: "Vehicle & Notes" → "section-vehicle-notes". */
export const sectionAnchorId = (title: string): string =>
  `section-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')}`;
