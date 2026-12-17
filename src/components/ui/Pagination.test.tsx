// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Pagination from './Pagination';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = { page: 1, pageCount: 40, total: 1000, pageSize: 25, onPage: vi.fn() };

it('a capped total is stated honestly', () => {
  const { rerender } = render(<Pagination {...props} countCapped />);
  expect(screen.getByText('1–25 of 1,000 loaded · 1,000+ total')).toBeTruthy();
  rerender(<Pagination {...props} noun="vehicle" />);
  expect(screen.getByText('1–25 of 1,000 vehicles')).toBeTruthy();
});

it('disabled Previous is readable, not faded', () => {
  render(<Pagination {...props} />);
  const previous = screen.getByRole('button', { name: 'Previous page' });
  expect(previous.hasAttribute('disabled')).toBe(true);
  expect(previous.className).toContain('bg-disabled-bg');
  expect(previous.className).not.toContain('opacity');
});

function setupScroll(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query === '(prefers-reduced-motion: reduce)' }));
  const target = document.createElement('div');
  target.scrollIntoView = vi.fn();
  const onPage = vi.fn();
  render(<Pagination {...props} onPage={onPage} scrollTargetRef={{ current: target }} />);
  return { target, onPage };
}

it('changing page scrolls the table to its top', () => {
  const { target, onPage } = setupScroll(false);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(onPage).toHaveBeenCalledWith(2);
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
});

it('uses auto scrolling for reduced motion and skips the current page', () => {
  const { target } = setupScroll(true);
  fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
  expect(target.scrollIntoView).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
});
