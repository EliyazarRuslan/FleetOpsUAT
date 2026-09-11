// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AmberBar, AttentionBar } from './bars';

afterEach(cleanup);
it('links queued work to review instead of offering bulk deletion', () => {
  render(<AmberBar label="Offline — 2 queued" pending={2} online={false} busy={false} onRetry={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Review submissions' }).getAttribute('href')).toBe('/m/sync');
  expect((screen.getByRole('button', { name: 'Retry now' }) as HTMLButtonElement).disabled).toBe(true);
});
it('keeps failed submissions reviewable', () => {
  render(<AttentionBar failed={2} />);
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Review submissions' }).getAttribute('href')).toBe('/m/sync');
  expect(screen.getByRole('status').textContent).toContain('2 items need attention');
});
it('does not offer review for an empty offline queue', () => {
  render(<AmberBar label="Offline" pending={0} online={false} busy={false} onRetry={vi.fn()} />);
  expect(screen.queryByRole('link', { name: 'Review submissions' })).toBeNull();
});
it('disables another retry while syncing without blocking review', () => {
  render(<AmberBar label="Syncing 2 queued items…" pending={2} online={true} busy={true} onRetry={vi.fn()} />);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('link', { name: 'Review submissions' })).toBeTruthy();
});
