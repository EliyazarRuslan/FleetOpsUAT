/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import GuideNotFound from './not-found';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('guide not-found', () => {
  it('offers Welcome and opens the guide search', () => {
    const seen: KeyboardEvent[] = [];
    const onKey = (e: KeyboardEvent) => seen.push(e);
    window.addEventListener('keydown', onKey);
    render(<GuideNotFound />);
    expect(screen.getByRole('link', { name: /go to welcome/i })).toHaveAttribute('href', '/guide');
    fireEvent.click(screen.getByRole('button', { name: /search the guide/i }));
    window.removeEventListener('keydown', onKey);
    expect(seen).toHaveLength(1);
    expect(seen[0].key).toBe('k');
    expect(seen[0].ctrlKey).toBe(true);
  });
});
