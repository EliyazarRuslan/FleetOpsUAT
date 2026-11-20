/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import SectionJumpList from './SectionJumpList';
import { firstInView } from './useSectionInView';

type Entry = { target: Element; isIntersecting: boolean };
let notify: (entries: Entry[]) => void = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SECTIONS = [
  { id: 'sec-a', title: 'Alpha', status: 'complete' as const },
  { id: 'sec-b', title: 'Bravo', status: 'complete' as const },
];

function page() {
  return (
    <>
      <SectionJumpList sections={SECTIONS} />
      <section id="sec-a" />
      <section id="sec-b" />
    </>
  );
}

describe('section in view', () => {
  it('picks the first section, in form order, that is on screen', () => {
    expect(firstInView(['a', 'b', 'c'], new Set(['c', 'b']))).toBe('b');
    expect(firstInView(['a', 'b'], new Set())).toBeNull();
  });

  it('marks the chip of the section being read, and moves the mark as the reader scrolls', () => {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: Entry[]) => void) { notify = cb; }
      observe() {}
      disconnect() {}
    });
    render(page());
    const chip = (name: string) => screen.getByRole('link', { name: new RegExp(name) });
    expect(chip('Alpha')).not.toHaveAttribute('aria-current');

    act(() => notify([{ target: document.getElementById('sec-a')!, isIntersecting: true }]));
    expect(chip('Alpha')).toHaveAttribute('aria-current', 'location');
    expect(chip('Bravo')).not.toHaveAttribute('aria-current');

    act(() => notify([
      { target: document.getElementById('sec-a')!, isIntersecting: false },
      { target: document.getElementById('sec-b')!, isIntersecting: true },
    ]));
    expect(chip('Alpha')).not.toHaveAttribute('aria-current');
    expect(chip('Bravo')).toHaveAttribute('aria-current', 'location');
  });

  it('without an observer (old webview) no chip is marked and the strip still renders', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(page());
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(document.querySelector('[aria-current]')).toBeNull();
  });
});
