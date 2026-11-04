import { describe, expect, it } from 'vitest';
import {
  ACTION_CATEGORIES,
  ACTION_SOURCES,
  ACTION_STATUSES,
  CHECK_STATUSES,
  CONSUMED_KINDS,
  ENFORCEMENT_MODES,
  PREOPEN_EVENT_KINDS,
  preopenCheckHref,
} from './types';

// Widths of the VARCHAR columns each vocabulary is stored in (Task 1.3 DDL).
const VOCABULARIES: ReadonlyArray<[string, readonly string[], number]> = [
  ['check statuses', CHECK_STATUSES, 16],
  ['action sources', ACTION_SOURCES, 10],
  ['action categories', ACTION_CATEGORIES, 16],
  ['action statuses', ACTION_STATUSES, 12],
  ['consumed kinds', CONSUMED_KINDS, 20],
  ['event kinds', PREOPEN_EVENT_KINDS, 20],
];

describe('pre-open vocabulary', () => {
  it.each(VOCABULARIES)('%s are unique', (_name, values) => {
    expect(new Set(values).size).toBe(values.length);
    expect(values.length).toBeGreaterThan(0);
  });

  it.each(VOCABULARIES)('%s fit their column width', (_name, values, width) => {
    for (const value of values) expect(value.length).toBeLessThanOrEqual(width);
  });

  it('enforcement modes are unique', () => {
    expect(new Set(ENFORCEMENT_MODES).size).toBe(ENFORCEMENT_MODES.length);
  });

  it('builds an encoded deep link to a check', () => {
    expect(preopenCheckHref('a b&c')).toBe('/pre-open?check=a%20b%26c');
  });
});
