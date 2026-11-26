import { describe, expect, it } from 'vitest';
import { fieldSpanClass } from './fieldSpan';

describe('fieldSpanClass', () => {
  it('keeps a half field to one column on every width', () => {
    expect(fieldSpanClass({ kind: 'date', half: true })).toBe('col-span-1');
  });

  it('lets a full text field share a tablet row', () => {
    expect(fieldSpanClass({ kind: 'text' })).toBe('col-span-2');
    expect(fieldSpanClass({ kind: 'select' })).toBe('col-span-2');
  });

  it('gives free text and the gauges the whole tablet row', () => {
    for (const kind of ['textarea', 'fuel', 'ev', 'selectDetail'] as const) {
      expect(fieldSpanClass({ kind })).toBe('col-span-2 md:col-span-4');
    }
  });
});
