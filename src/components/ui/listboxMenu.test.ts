/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { isListboxScroll, scrollOptionIntoMenu, triggerRectMoved } from './listboxMenu';

describe('scrollOptionIntoMenu', () => {
  it('scrolls the menu so the option is visible without touching the window', () => {
    const menu = document.createElement('div');
    Object.defineProperty(menu, 'clientHeight', { value: 40 });
    menu.scrollTop = 0;
    const first = document.createElement('div');
    Object.defineProperty(first, 'offsetTop', { value: 0 });
    Object.defineProperty(first, 'offsetHeight', { value: 40 });
    const second = document.createElement('div');
    Object.defineProperty(second, 'offsetTop', { value: 80 });
    Object.defineProperty(second, 'offsetHeight', { value: 40 });
    menu.append(first, second);

    scrollOptionIntoMenu(menu, 1);
    expect(menu.scrollTop).toBe(80);
  });

  it('no-ops when the menu or index is missing', () => {
    expect(() => scrollOptionIntoMenu(null, 0)).not.toThrow();
    expect(() => scrollOptionIntoMenu(document.createElement('div'), 3)).not.toThrow();
  });
});

describe('isListboxScroll', () => {
  it('is true only for events inside the menu', () => {
    const menu = document.createElement('ul');
    const option = document.createElement('li');
    menu.append(option);
    expect(isListboxScroll(menu, option)).toBe(true);
    expect(isListboxScroll(menu, document.createElement('div'))).toBe(false);
    expect(isListboxScroll(null, option)).toBe(false);
  });
});

describe('triggerRectMoved', () => {
  function rect(top: number, left: number): DOMRect {
    return { top, left, bottom: top + 10, right: left + 10, width: 10, height: 10, x: left, y: top, toJSON: () => ({}) };
  }
  it('ignores sub-pixel jitter', () => {
    expect(triggerRectMoved(rect(100, 20), rect(100.4, 20.3))).toBe(false);
  });
  it('detects a real move from the scrolling main pane', () => {
    expect(triggerRectMoved(rect(100, 20), rect(140, 20))).toBe(true);
  });
});
