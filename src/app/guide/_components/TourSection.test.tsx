/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GuideTourSection } from '../_content/types';

vi.mock('../_content/shot-meta', () => ({
  SHOT_META: {
    'demo-desk': { width: 2000, height: 1250, points: { 1: { x: 10, y: 20 }, 2: { x: 50, y: 60 } } },
  },
}));

import { TourSection } from './TourSection';

const section = (shotId: string): GuideTourSection => ({
  heading: 'Find your way around',
  shot: {
    id: shotId,
    kind: 'desktop',
    alt: 'The FleetOps home page',
    caption: 'Your home page after you sign in',
    marks: [
      { n: 1, label: 'Sidebar menu' },
      { n: 2, label: 'Page search box' },
    ],
  },
  steps: [
    { text: 'Pick a module from the menu.', mark: 1 },
    { text: 'Type a plate in the search box.', mark: 2, button: 'Search' },
    { text: 'No marker on this one.' },
  ],
});

const marker = (n: number) => document.querySelector(`[data-mark="${n}"]`);

const originalScroll = Element.prototype.scrollIntoView;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Element.prototype.scrollIntoView = originalScroll;
});

describe('TourSection', () => {
  it('lights the matching marker while a step is hovered', () => {
    render(<TourSection section={section('demo-desk')} />);
    expect(marker(2)).toHaveAttribute('data-active', 'false');
    const step = screen.getByText('Type a plate in the search box.').closest('li');
    if (!step) throw new Error('step not rendered as a list item');
    fireEvent.mouseEnter(step);
    expect(marker(2)).toHaveAttribute('data-active', 'true');
    expect(marker(1)).toHaveAttribute('data-active', 'false');
    fireEvent.mouseLeave(step);
    expect(marker(2)).toHaveAttribute('data-active', 'false');
  });

  it('lights the matching step while a marker is hovered, and names markers by number and label', () => {
    render(<TourSection section={section('demo-desk')} />);
    const button = screen.getByRole('button', { name: '1: Sidebar menu' });
    fireEvent.mouseEnter(button);
    const step = screen.getByText('Pick a module from the menu.').closest('li');
    expect(step).toHaveAttribute('data-active', 'true');
  });

  it('scrolls the marker\'s own step into view when the marker is clicked', () => {
    const scroll = vi.fn(function scrollIntoView(this: Element) {});
    Element.prototype.scrollIntoView = scroll;
    render(<TourSection section={section('demo-desk')} />);
    fireEvent.click(screen.getByRole('button', { name: '2: Page search box' }));
    expect(scroll).toHaveBeenCalledTimes(1);
    const step = screen.getByText('Type a plate in the search box.').closest('li');
    expect(scroll.mock.contexts[0]).toBe(step);
  });

  it('describes each marker by its step text', () => {
    render(<TourSection section={section('demo-desk')} />);
    expect(screen.getByRole('button', { name: '2: Page search box' })).toHaveAccessibleDescription(/Type a plate in the search box/);
  });

  it('keeps a keyboard-focused step lit when the mouse leaves', () => {
    render(<TourSection section={section('demo-desk')} />);
    const pin = screen.getByRole('button', { name: 'Show marker 2 on the screenshot' });
    fireEvent.focus(pin);
    expect(marker(2)).toHaveAttribute('data-active', 'true');
    const step = pin.closest('li');
    if (!step) throw new Error('no step');
    fireEvent.mouseEnter(step);
    fireEvent.mouseLeave(step);
    expect(marker(2)).toHaveAttribute('data-active', 'true');
    fireEvent.blur(pin);
    expect(marker(2)).toHaveAttribute('data-active', 'false');
  });

  it('numbers every step in written order, marked or not', () => {
    render(<TourSection section={section('demo-desk')} />);
    const ords = Array.from(document.querySelectorAll('.ug-step-ord')).map((n) => n.textContent);
    expect(ords).toEqual(['01', '02', '03']);
  });

  it('prefixes marker and step ids so two guides can share a page', () => {
    render(
      <>
        <TourSection section={section('demo-desk')} idPrefix="a-" />
        <TourSection section={section('demo-desk')} idPrefix="b-" />
      </>,
    );
    const ids = Array.from(document.querySelectorAll('[id]')).map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('renders button names as chips', () => {
    render(<TourSection section={section('demo-desk')} />);
    expect(screen.getByText('Search')).toHaveClass('guide-chip');
  });

  it('shows a framed placeholder with the caption when the shot has no meta', () => {
    render(<TourSection section={section('not-shot-yet')} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('Your home page after you sign in')).toBeVisible();
    expect(marker(1)).toBeNull();
  });
});
