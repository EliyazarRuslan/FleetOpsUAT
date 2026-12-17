// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import NotFound from './not-found';
import AppError from './error';

it('clears a boot look when the app fails before the provider mounts', () => {
  Object.assign(document.documentElement.dataset, { theme: 'plum', mode: 'dark', chrome: 'dark' });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { unmount } = render(<AppError error={new Error('app failure')} reset={vi.fn()} />);
  try {
    for (const key of ['theme', 'mode', 'chrome']) expect(document.documentElement.dataset[key]).toBeUndefined();
  } finally {
    unmount();
    log.mockRestore();
  }
});

it('clears the boot look on a dashboard 404 before the provider mounts', () => {
  Object.assign(document.documentElement.dataset, { theme: 'plum', mode: 'dark', chrome: 'dark' });
  const { unmount } = render(<NotFound />);
  try {
    for (const key of ['theme', 'mode', 'chrome']) expect(document.documentElement.dataset[key]).toBeUndefined();
  } finally {
    unmount();
  }
});
