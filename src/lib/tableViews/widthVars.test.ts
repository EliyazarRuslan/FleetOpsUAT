// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { serializeCspStyle } from '@/lib/csp-style';
import { MAX_COLUMNS } from './schema';
import { clearWidthPreview, columnPx, columnWidthStyle, columnWidthVar, writeWidthPreview } from './widthVars';

describe('width custom properties', () => {
  it('builds px-only custom properties that pass the CSP serializer', () => {
    const style = columnWidthStyle([{ index: 0, width: 112 }, { index: 3, width: 200 }]);
    expect(style).toEqual({ '--fc-cw-0': '112px', '--fc-cw-3': '200px', '--fc-rt-w': '312px' });
    expect(serializeCspStyle(style)).toBe('--fc-cw-0:112px;--fc-cw-3:200px;--fc-rt-w:312px');
  });

  it('rejects anything that is not an integer px width or a valid index', () => {
    for (const bad of [NaN, Infinity, 47, 1201, 10.5, '100px', '100px;color:red', null]) {
      expect(() => columnPx(bad)).toThrow();
    }
    for (const bad of [-1, MAX_COLUMNS, 1.5, '0', '0;x']) expect(() => columnWidthVar(bad)).toThrow();
  });
});

describe('CSSOM drag preview writer', () => {
  it('writes only validated values and cleans up fully', () => {
    const table = document.createElement('table');
    expect(writeWidthPreview(table, 2, 180, 900)).toBe(true);
    expect(table.style.getPropertyValue('--fc-cw-2')).toBe('180px');
    expect(table.style.getPropertyValue('--fc-rt-w')).toBe('900px');
    clearWidthPreview(table, 2);
    expect(table.hasAttribute('style')).toBe(false);
  });

  it('rejects non-numeric and injected values without writing anything', () => {
    const table = document.createElement('table');
    const attempts: Array<[unknown, unknown, unknown]> = [
      [0, '180px', 900], [0, '180px; background:url(x)', 900], [0, 'expression(alert(1))', 900],
      [0, NaN, 900], [0, Infinity, 900], ['0;}', 180, 900], [0, 180, '900px'], [0, 180, -1], [0, 5000, 900],
    ];
    for (const [i, w, t] of attempts) expect(writeWidthPreview(table, i, w, t)).toBe(false);
    expect(table.hasAttribute('style')).toBe(false);
    expect(writeWidthPreview(null, 0, 180, 900)).toBe(false);
  });
});

describe('table-views.css', () => {
  const css = readFileSync('src/app/table-views.css', 'utf8');
  it('defines exactly MAX_COLUMNS static column classes', () => {
    const rules = css.match(/^\.fc-cw-(\d+) \{ width: var\(--fc-cw-\1\);/gm) ?? [];
    expect(rules).toHaveLength(MAX_COLUMNS);
  });
  it('is imported from globals.css', () => {
    expect(readFileSync('src/app/globals.css', 'utf8')).toContain('@import "./table-views.css";');
  });
  it('uses tokens, not hex colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
