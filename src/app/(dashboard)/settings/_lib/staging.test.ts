import { describe, expect, it } from 'vitest';
import { stageFlag, withoutKeys } from './staging';

describe('stageFlag', () => {
  it('stages a change against the saved value', () => {
    expect(stageFlag({}, 'a', true, false)).toEqual({ a: true });
  });

  it('drops the entry when toggled back to the saved value', () => {
    expect(stageFlag({ a: true }, 'a', false, false)).toEqual({});
  });

  it('keeps an explicit value when nothing is saved yet', () => {
    expect(stageFlag({}, 'a', false, undefined)).toEqual({ a: false });
  });

  it('never mutates the input', () => {
    const staged = Object.freeze({ a: true });
    const next = stageFlag(staged, 'b', true, false);
    expect(next).not.toBe(staged);
    expect(staged).toEqual({ a: true });
  });
});

describe('withoutKeys', () => {
  it('removes the saved keys and keeps the rest', () => {
    expect(withoutKeys({ a: true, b: false, c: true }, ['a', 'c'])).toEqual({ b: false });
  });
});
