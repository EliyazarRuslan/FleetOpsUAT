import { describe, expect, it, vi } from 'vitest';
import type { KeyboardEvent } from 'react';
import { rowToggleProps } from './rowToggle';

const key = (k: string, self = true) => {
  const el = {};
  return { key: k, target: el, currentTarget: self ? el : {}, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLElement>;
};

describe('rowToggleProps', () => {
  it('toggles on Enter and Space only', () => {
    const onToggle = vi.fn();
    const props = rowToggleProps(false, onToggle);
    props.onKeyDown(key('Enter'));
    props.onKeyDown(key(' '));
    props.onKeyDown(key('a'));
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(props['aria-expanded']).toBe(false);
  });
  it('ignores keys from controls inside the row', () => {
    const onToggle = vi.fn();
    rowToggleProps(true, onToggle).onKeyDown(key('Enter', false));
    expect(onToggle).not.toHaveBeenCalled();
  });
});
