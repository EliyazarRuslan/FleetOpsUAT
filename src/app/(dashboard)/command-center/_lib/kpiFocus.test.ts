import { describe, expect, it } from 'vitest';
import { kpiSectionVisible, parseKpiFocus, toggleKpiFocus, filterNeedsYouRows } from './kpiFocus';

const SLOTS = ['AM', 'PM'];

describe('parseKpiFocus', () => {
  it('accepts slot keys and fixed sections', () => {
    expect(parseKpiFocus('AM', SLOTS)).toBe('AM');
    expect(parseKpiFocus('waitlist', SLOTS)).toBe('waitlist');
    expect(parseKpiFocus('breakdown', SLOTS)).toBe('breakdown');
  });
  it('drops unknown values and total', () => {
    expect(parseKpiFocus('nope', SLOTS)).toBeNull();
    expect(parseKpiFocus('total', SLOTS)).toBeNull();
    expect(parseKpiFocus(null, SLOTS)).toBeNull();
  });
});

describe('toggleKpiFocus', () => {
  it('selects, then clears on a second click', () => {
    expect(toggleKpiFocus(null, 'AM')).toBe('AM');
    expect(toggleKpiFocus('AM', 'AM')).toBeNull();
    expect(toggleKpiFocus('AM', 'PM')).toBe('PM');
  });
  it('total always clears', () => {
    expect(toggleKpiFocus('AM', 'total')).toBeNull();
  });
});

describe('kpiSectionVisible', () => {
  it('shows everything with no focus', () => {
    expect(kpiSectionVisible(null, 'AM')).toBe(true);
    expect(kpiSectionVisible(null, 'backlog')).toBe(true);
  });
  it('shows only the focused slot', () => {
    expect(kpiSectionVisible('AM', 'AM')).toBe(true);
    expect(kpiSectionVisible('AM', 'PM')).toBe(false);
    expect(kpiSectionVisible('AM', 'breakdown')).toBe(false);
  });
  it('wait list and open rental both show the backlog', () => {
    expect(kpiSectionVisible('waitlist', 'backlog')).toBe(true);
    expect(kpiSectionVisible('open-rental', 'backlog')).toBe(true);
    expect(kpiSectionVisible('open-rental', 'ready-return')).toBe(false);
  });
  it('ready to return and breakdown map to their sections', () => {
    expect(kpiSectionVisible('ready-return', 'ready-return')).toBe(true);
    expect(kpiSectionVisible('breakdown', 'breakdown')).toBe(true);
    expect(kpiSectionVisible('breakdown', 'AM')).toBe(false);
  });
});

describe('filterNeedsYouRows', () => {
  const rows = [
    { id: 'a', jobPic: null, replacementVehicle: null, jobScope: 'wash', status: 'PENDING' },
    { id: 'b', jobPic: 'Ann', replacementVehicle: null, jobScope: 'wash', status: 'PENDING' },
    { id: 'c', jobPic: null, replacementVehicle: null, jobScope: 'wash', status: 'COMPLETED' },
  ];
  it('returns every row without a filter', () => {
    expect(filterNeedsYouRows(rows, 'AM', null)).toHaveLength(3);
  });
  it('keeps only matching open rows', () => {
    expect(filterNeedsYouRows(rows, 'AM', 'no-pic').map((r) => r.id)).toEqual(['a']);
  });
});
