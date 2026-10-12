import { describe, expect, it } from 'vitest';
import { pageCountFor, pageRange, pageWindow } from './pageWindow';

describe('pageWindow', () => {
  it('lists every page when there are seven or fewer', () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('pins the edges and marks gaps with null', () => {
    expect(pageWindow(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
    expect(pageWindow(1, 12)).toEqual([1, 2, null, 12]);
    expect(pageWindow(12, 12)).toEqual([1, null, 11, 12]);
  });
});

describe('pageCountFor', () => {
  it('is at least one page', () => {
    expect(pageCountFor(0, 50)).toBe(1);
    expect(pageCountFor(101, 50)).toBe(3);
  });
});

describe('pageRange', () => {
  it('describes the visible slice with separators and a pluralised noun', () => {
    expect(pageRange(2, 50, 1234, 'vehicle')).toBe('51–100 of 1,234 vehicles');
    expect(pageRange(1, 50, 1, 'vehicle')).toBe('1–1 of 1 vehicle');
    expect(pageRange(1, 50, 0, 'job')).toBe('0 jobs');
    expect(pageRange(3, 50, 120)).toBe('101–120 of 120');
  });
});
