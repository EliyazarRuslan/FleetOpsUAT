import { describe, it, expect } from 'vitest';
import { parseTypes, serializeTypes, typeFilterReducer } from './typeFilter';
import type { VehicleEventType } from './types';

describe('typeFilterReducer', () => {
  it('starts empty, meaning every type', () => {
    expect(serializeTypes([])).toBe('');
  });

  it('adds a type on first toggle and removes it on the second', () => {
    const once = typeFilterReducer([], { kind: 'toggle', value: 'job' });
    expect(once).toEqual(['job']);
    expect(typeFilterReducer(once, { kind: 'toggle', value: 'job' })).toEqual([]);
  });

  it('multi-selects, always in canonical order regardless of click order', () => {
    const clicked: VehicleEventType[] = ['edit', 'breakdown', 'job'];
    const state = clicked.reduce<readonly VehicleEventType[]>(
      (acc, value) => typeFilterReducer(acc, { kind: 'toggle', value }),
      [],
    );
    expect(state).toEqual(['job', 'breakdown', 'edit']);
  });

  it('never mutates the previous state', () => {
    const state: readonly VehicleEventType[] = ['job'];
    typeFilterReducer(state, { kind: 'toggle', value: 'wash' });
    expect(state).toEqual(['job']);
  });

  it('replaces the whole selection, dropping duplicates', () => {
    expect(typeFilterReducer(['job'], { kind: 'replace', values: ['wash', 'wash', 'accident'] })).toEqual([
      'accident',
      'wash',
    ]);
  });

  it('clears to empty and keeps identity when already empty', () => {
    expect(typeFilterReducer(['job', 'wash'], { kind: 'clear' })).toEqual([]);
    const empty: readonly VehicleEventType[] = [];
    expect(typeFilterReducer(empty, { kind: 'clear' })).toBe(empty);
  });
});

describe('serializeTypes / parseTypes', () => {
  it('round-trips a selection through the query param', () => {
    const state: VehicleEventType[] = ['job', 'lta'];
    expect(serializeTypes(state)).toBe('job,lta');
    expect(parseTypes(serializeTypes(state))).toEqual(state);
  });

  it('normalises order and case, and drops unknown types', () => {
    expect(parseTypes('EDIT, job ,nonsense')).toEqual(['job', 'edit']);
  });

  it('treats a missing or empty param as no filter', () => {
    expect(parseTypes(null)).toEqual([]);
    expect(parseTypes('')).toEqual([]);
  });
});
