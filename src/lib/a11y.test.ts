import { expect, it, vi } from 'vitest';
import { preferredScrollBehavior } from './a11y';

it('reads the current reduced-motion preference at each scroll', ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const media = { matches: false };
  const matchMedia = vi.fn(() => media);
  vi.stubGlobal('window', { matchMedia });

  expect(preferredScrollBehavior()).toBe('smooth');
  expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
  media.matches = true;
  expect(preferredScrollBehavior()).toBe('auto');
});
