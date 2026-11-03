import { describe, expect, it } from 'vitest';
import { diffRevisions, normaliseDescription, parseRevisionSnapshot, type DiffLine, type RevisionSide } from './revisionDiff';

const l = (description: string, o: Partial<DiffLine> = {}): DiffLine => ({
  itemType: 'material', description, quantity: 1, unitPrice: 10, ...o,
});
const side = (lines: DiffLine[], subtotal = 0): RevisionSide => ({ lines, subtotal });

describe('normaliseDescription', () => {
  it('lowercases, trims and collapses spaces', () => {
    expect(normaliseDescription('  Brake   PAD\tfront ')).toBe('brake pad front');
  });
});

describe('diffRevisions', () => {
  it('identical revisions → no changes', () => {
    const lines = [l('Brake pad'), l('Labour', { itemType: 'labor' })];
    expect(diffRevisions(side(lines, 20), side(lines, 20))).toEqual({ added: [], removed: [], changed: [], subtotalDelta: 0 });
  });

  it('matches by type + normalised description regardless of order and case', () => {
    const prev = side([l('Brake pad', { unitPrice: 10 }), l('Oil filter')]);
    const next = side([l('oil  FILTER '), l('brake pad', { unitPrice: 12.5 })]);
    expect(diffRevisions(prev, next).changed).toEqual([
      { description: 'brake pad', itemType: 'material', field: 'unitPrice', from: 10, to: 12.5 },
    ]);
  });

  it('reports added and removed lines and the subtotal delta', () => {
    const prev = side([l('Brake pad'), l('Wiper', { unitPrice: 5 })], 15);
    const next = side([l('Brake pad'), l('Bulb', { itemType: 'other', unitPrice: 3 }), l('Battery', { unitPrice: 120 })], 133.1);
    const d = diffRevisions(prev, next);
    // 'Wiper' (index 1) pairs with 'Bulb' (index 1) by position → changes, not add/remove.
    expect(d.changed.map((c) => c.field)).toEqual(['description', 'itemType', 'unitPrice']);
    expect(d.added).toEqual([l('Battery', { unitPrice: 120 })]);
    expect(d.removed).toEqual([]);
    expect(d.subtotalDelta).toBe(118.1);
  });

  it('pure removals when next is shorter and keys differ beyond its length', () => {
    const d = diffRevisions(side([l('A'), l('B'), l('C')], 30), side([l('A')], 10));
    expect(d.removed.map((x) => x.description)).toEqual(['B', 'C']);
    expect(d.added).toEqual([]);
    expect(d.subtotalDelta).toBe(-20);
  });

  it('same description with a new type is an itemType change, not add + remove', () => {
    const d = diffRevisions(side([l('Alignment', { itemType: 'labor' }), l('Pad')]), side([l('Pad'), l('Alignment', { itemType: 'service' })]));
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.changed).toEqual([{ description: 'Alignment', itemType: 'service', field: 'itemType', from: 'labor', to: 'service' }]);
  });

  it('quantity change', () => {
    const d = diffRevisions(side([l('Pad', { quantity: 2 })]), side([l('Pad', { quantity: 4 })]));
    expect(d.changed).toEqual([{ description: 'Pad', itemType: 'material', field: 'quantity', from: 2, to: 4 }]);
  });

  it('duplicate descriptions pair in order', () => {
    const d = diffRevisions(side([l('Pad', { unitPrice: 1 }), l('Pad', { unitPrice: 2 })]), side([l('Pad', { unitPrice: 1 }), l('Pad', { unitPrice: 3 })]));
    expect(d.changed).toEqual([{ description: 'Pad', itemType: 'material', field: 'unitPrice', from: 2, to: 3 }]);
  });

  it('ignores sub-cent float noise', () => {
    expect(diffRevisions(side([l('Pad', { unitPrice: 0.1 + 0.2 })]), side([l('Pad', { unitPrice: 0.3 })])).changed).toEqual([]);
  });

  it('does not mutate its inputs and returns fresh line objects', () => {
    const prev = Object.freeze({ subtotal: 10, lines: Object.freeze([Object.freeze(l('X'))]) });
    const next = Object.freeze({ subtotal: 20, lines: Object.freeze([Object.freeze(l('Y', { itemType: 'labor' })), Object.freeze(l('Z'))]) });
    const d = diffRevisions(prev, next);
    expect(d.added[0]).not.toBe(next.lines[1]);
    expect(d.added[0]).toEqual(next.lines[1]);
  });
});

describe('parseRevisionSnapshot', () => {
  it('reads the lifecycle snapshot shape', () => {
    const raw = JSON.stringify({ lines: [{ itemType: 'material', description: 'Pad', quantity: 1, unitPrice: 10, totalPrice: 10 }], subtotal: 10, taxAmount: 0.9, totalAmount: 10.9, notes: null });
    expect(parseRevisionSnapshot(raw)).toEqual({ subtotal: 10, lines: [{ itemType: 'material', description: 'Pad', quantity: 1, unitPrice: 10, totalPrice: 10 }] });
  });
  it.each([[null], [''], ['{bad'], [JSON.stringify({ note: 'x' })], [JSON.stringify({ lines: [{}], subtotal: 1 })]])('%s → null', (raw) => {
    expect(parseRevisionSnapshot(raw)).toBeNull();
  });
});
