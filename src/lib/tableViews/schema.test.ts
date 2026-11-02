import { describe, expect, it } from 'vitest';
import {
  MAX_COLUMNS, MAX_DOC_CHARS, MAX_VIEWS, TableViewsError, parseTableViewsDoc, serializeTableViewsDoc,
  viewNameProblem, type NamedView, type TableViewsDoc,
} from './schema';
import { NOW, UUID_A, UUID_B, namedView } from '@/test/tableViewsFixtures';

const uuid = (n: number) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;

describe('parseTableViewsDoc', () => {
  it('round-trips a valid document', () => {
    const doc: TableViewsDoc = { v: 1, views: [namedView()], activeViewId: UUID_A };
    const parsed = parseTableViewsDoc(JSON.parse(serializeTableViewsDoc(doc)));
    expect(parsed).toEqual({ kind: 'ok', doc, droppedViews: 0 });
  });

  it('treats null, strings, arrays and wrong shapes as empty (corrupt JSON falls back to Standard)', () => {
    for (const raw of [null, undefined, 'garbage', 42, [], { v: 1 }, { v: 'x', views: [] }, { views: [] }]) {
      expect(parseTableViewsDoc(raw)).toEqual({ kind: 'empty' });
    }
  });

  it('reports a newer version as read-only instead of parsing it', () => {
    expect(parseTableViewsDoc({ v: 2, views: 'whatever' })).toEqual({ kind: 'newer', version: 2 });
  });

  it('drops an invalid view and keeps its siblings', () => {
    const parsed = parseTableViewsDoc({
      v: 1,
      views: [namedView(), { ...namedView({ id: UUID_B, name: 'Bad' }), columns: [{ key: 'a b', visible: true }] }],
      activeViewId: UUID_B,
    });
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.doc.views.map((v) => v.name)).toEqual(['Mine']);
    expect(parsed.droppedViews).toBe(1);
    expect(parsed.doc.activeViewId).toBeNull();
  });

  it('drops duplicate ids, duplicate names (case-insensitive) and reserved names', () => {
    const parsed = parseTableViewsDoc({
      v: 1,
      views: [namedView(), namedView({ name: 'Other' }), namedView({ id: UUID_B, name: 'MINE' }), namedView({ id: uuid(3), name: 'Standard' })],
      activeViewId: null,
    });
    expect(parsed.kind === 'ok' && parsed.doc.views.map((v) => v.name)).toEqual(['Mine']);
    expect(parsed.kind === 'ok' && parsed.droppedViews).toBe(3);
  });

  it('rejects out-of-range widths, bad keys and long filter values per view', () => {
    const bad = [
      { columns: [{ key: 'model', visible: true, width: 47 }] },
      { columns: [{ key: 'model', visible: true, width: 1201 }] },
      { columns: [{ key: 'model', visible: true, width: 100.5 }] },
      { columns: [{ key: 'a.b', visible: true }] },
      { columns: [{ key: '', visible: true }] },
      { columns: [{ key: 'x'.repeat(49), visible: true }] },
      { filters: { type: 'x'.repeat(101) } },
      { name: 'x'.repeat(41) },
      { columns: Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => ({ key: `c${i}`, visible: true })) },
    ];
    for (const patch of bad) {
      const parsed = parseTableViewsDoc({ v: 1, views: [{ ...namedView(), ...patch }], activeViewId: null });
      expect(parsed.kind === 'ok' && parsed.droppedViews, JSON.stringify(patch).slice(0, 60)).toBe(1);
    }
  });

  it('keeps at most MAX_VIEWS views', () => {
    const views = Array.from({ length: MAX_VIEWS + 2 }, (_, i) => namedView({ id: uuid(i + 1), name: `V${i}` }));
    const parsed = parseTableViewsDoc({ v: 1, views, activeViewId: null });
    expect(parsed.kind === 'ok' && parsed.doc.views).toHaveLength(MAX_VIEWS);
  });
});

describe('serializeTableViewsDoc', () => {
  it('refuses more than MAX_VIEWS views', () => {
    const views = Array.from({ length: MAX_VIEWS + 1 }, (_, i) => namedView({ id: uuid(i + 1), name: `V${i}` }));
    expect(() => serializeTableViewsDoc({ v: 1, views, activeViewId: null })).toThrow(TableViewsError);
  });

  it('refuses duplicate names', () => {
    expect(() => serializeTableViewsDoc({ v: 1, views: [namedView(), namedView({ id: UUID_B, name: 'mine' })], activeViewId: null }))
      .toThrow(/already exists/);
  });

  it('fits the worst realistic case under the server cap and enforces the client budget', () => {
    const key = (i: number) => `${'k'.repeat(44)}${String(i).padStart(4, '0')}`;
    const fullView = (i: number): NamedView => ({
      id: uuid(i + 1),
      name: `View ${i}`.padEnd(40, '.'),
      columns: Array.from({ length: MAX_COLUMNS }, (_, c) => ({ key: key(c), visible: c % 2 === 0, width: 1200 })),
      sort: { key: key(0), dir: 'desc' },
      filters: Object.fromEntries(['f1', 'f2', 'f3', 'f4', 'f5'].map((f) => [f, 'x'.repeat(100)])),
      createdAt: NOW,
      updatedAt: NOW,
    });
    const views = Array.from({ length: MAX_VIEWS }, (_, i) => fullView(i));
    const size = JSON.stringify({ v: 1, views, activeViewId: null }).length;
    expect(size).toBeLessThan(64_000);
    expect(size).toBeGreaterThan(MAX_DOC_CHARS);
    try {
      serializeTableViewsDoc({ v: 1, views, activeViewId: null });
      throw new Error('expected too-large');
    } catch (err) {
      expect(err).toBeInstanceOf(TableViewsError);
      expect((err as TableViewsError).code).toBe('too-large');
      expect((err as TableViewsError).message).toBe('You have too many saved views. Delete one first.');
    }
    expect(() => serializeTableViewsDoc({ v: 1, views: views.slice(0, 6), activeViewId: null })).not.toThrow();
  });
});

describe('viewNameProblem', () => {
  const views = [namedView()];
  it('validates names', () => {
    expect(viewNameProblem('  ', views)).toBe('Enter a name.');
    expect(viewNameProblem('x'.repeat(41), views)).toMatch(/40 characters/);
    expect(viewNameProblem('standard view', views)).toMatch(/reserved/);
    expect(viewNameProblem(' MINE ', views)).toMatch(/already exists/);
    expect(viewNameProblem('Mine', views, UUID_A)).toBeNull();
    expect(viewNameProblem('Fresh', views)).toBeNull();
  });
});
