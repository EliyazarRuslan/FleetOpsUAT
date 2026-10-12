// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { isFromNestedControl, rowClickProps } from './rowToggle';

function build() {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  const text = document.createElement('span');
  const button = document.createElement('button');
  const icon = document.createElement('span');
  button.appendChild(icon);
  cell.append(text, button);
  row.appendChild(cell);
  return { row, text, button, icon };
}

const click = (target: Element, currentTarget: Element) =>
  ({ target, currentTarget }) as unknown as MouseEvent<HTMLElement>;

describe('isFromNestedControl', () => {
  it('is false for plain content in the row', () => {
    const { row, text } = build();
    expect(isFromNestedControl(text, row)).toBe(false);
    expect(isFromNestedControl(row, row)).toBe(false);
  });
  it('is true for a control, or anything inside one', () => {
    const { row, button, icon } = build();
    expect(isFromNestedControl(button, row)).toBe(true);
    expect(isFromNestedControl(icon, row)).toBe(true);
  });
});

describe('rowClickProps', () => {
  it('activates on a click on plain row content', () => {
    const onActivate = vi.fn();
    const { row, text } = build();
    rowClickProps(onActivate).onClick(click(text, row));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
  it('ignores clicks that come from a control inside the row (the toggle button handles its own)', () => {
    const onActivate = vi.fn();
    const { row, icon } = build();
    rowClickProps(onActivate).onClick(click(icon, row));
    expect(onActivate).not.toHaveBeenCalled();
  });
  it('adds no keyboard or ARIA props: the real button carries those', () => {
    const props = rowClickProps(vi.fn()) as Record<string, unknown>;
    expect(Object.keys(props)).toEqual(['onClick']);
  });
});
