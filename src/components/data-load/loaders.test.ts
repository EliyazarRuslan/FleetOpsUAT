import { describe, expect, it } from 'vitest';
import { LOADERS, LOADER_KEYS, loaderSpec, sheetNameNotes } from './loaders';

describe('sheetNameNotes', () => {
  it('flags double, leading and trailing spaces', () => {
    expect(sheetNameNotes('Available  ST  TD  Workshop')).toEqual(['double spaces']);
    expect(sheetNameNotes('Long Term ')).toEqual(['trailing space']);
    expect(sheetNameNotes(' LOUST')).toEqual(['leading space']);
  });

  it('says nothing for a plain name', () => {
    expect(sheetNameNotes('Replacement Pool')).toEqual([]);
  });
});

describe('LOADERS', () => {
  it('gives every loader the same card structure', () => {
    for (const key of LOADER_KEYS) {
      const spec = loaderSpec(key);
      expect(spec.name).toBeTruthy();
      expect(spec.loads).toBeTruthy();
      expect(spec.steps).toHaveLength(3);
      expect(spec.template.href || spec.template.note).toBeTruthy();
    }
  });

  it('keeps the exact availability sheet names, spaces included', () => {
    expect(loaderSpec('vehicle-availability').sheets).toEqual(['Available  ST  TD  Workshop', 'LOUST', 'Long Term ']);
  });

  it('uses the tab label as the card name', () => {
    expect(LOADERS.map((l) => l.name)).toEqual(['Fleet listing', 'Replacement pool', 'Vehicle availability']);
  });
});
