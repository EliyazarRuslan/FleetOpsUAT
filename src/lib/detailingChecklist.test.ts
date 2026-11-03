import { describe, it, expect } from 'vitest';
import {
  checklistCaptionLabels,
  checklistIsEmpty,
  EMPTY_CHECKLIST,
  flattenChecklistPhotoUrls,
  parseChecklistPhotos,
} from './detailingChecklist';

describe('parseChecklistPhotos', () => {
  it('parses a valid JSON column value', () => {
    const raw = JSON.stringify({ front: ['/uploads/a'], back: [], obu: ['/uploads/b', '/uploads/c'], replacement: [] });
    expect(parseChecklistPhotos(raw)).toEqual({
      front: ['/uploads/a'],
      back: [],
      obu: ['/uploads/b', '/uploads/c'],
      replacement: [],
    });
  });

  it('accepts an already-parsed object', () => {
    expect(parseChecklistPhotos({ front: ['/uploads/a'] })).toEqual({
      front: ['/uploads/a'],
      back: [],
      obu: [],
      replacement: [],
    });
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty string', ''],
    ['bad JSON', '{not-json'],
    ['array', '[1,2]'],
    ['number', 5],
  ])('returns empty categories for %s', (_label, raw) => {
    expect(parseChecklistPhotos(raw)).toEqual(EMPTY_CHECKLIST);
  });

  it('drops non-string entries inside categories', () => {
    const raw = JSON.stringify({ front: ['/uploads/a', 5, null], back: 'nope' });
    expect(parseChecklistPhotos(raw)).toEqual({ front: ['/uploads/a'], back: [], obu: [], replacement: [] });
  });
});

describe('checklistIsEmpty', () => {
  it('true for empty, false when any category has a photo', () => {
    expect(checklistIsEmpty(EMPTY_CHECKLIST)).toBe(true);
    expect(checklistIsEmpty({ front: [], back: ['/uploads/x'], obu: [], replacement: [] })).toBe(false);
  });
});

describe('flattenChecklistPhotoUrls', () => {
  it('includes replacement (not only front/back/dashboard)', () => {
    expect(
      flattenChecklistPhotoUrls({
        front: ['/uploads/f'],
        back: ['/uploads/b'],
        obu: ['/uploads/d'],
        replacement: ['/uploads/r1', '/uploads/r2'],
      }),
    ).toEqual(['/uploads/f', '/uploads/b', '/uploads/d', '/uploads/r1', '/uploads/r2']);
  });

  it('returns [] for null/undefined', () => {
    expect(flattenChecklistPhotoUrls(null)).toEqual([]);
    expect(flattenChecklistPhotoUrls(undefined)).toEqual([]);
  });
});

describe('checklistCaptionLabels', () => {
  it('maps each url to its category label', () => {
    expect(
      checklistCaptionLabels({ front: ['/uploads/f'], back: [], obu: ['/uploads/o'], replacement: ['/uploads/r'] }),
    ).toEqual({
      '/uploads/f': 'Checklist · Front',
      '/uploads/o': 'Checklist · Dashboard',
      '/uploads/r': 'Replacement Vehicle',
    });
  });
});
