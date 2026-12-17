import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('keeps a custom mobile text size next to a text colour', () => {
    expect(cn('text-mobile-label font-semibold', 'text-charcoal')).toBe('text-mobile-label font-semibold text-charcoal');
    expect(cn('text-mobile-body', 'text-[var(--status-danger-fg)]')).toBe('text-mobile-body text-[var(--status-danger-fg)]');
    expect(cn('text-mobile-support text-neutral-600')).toBe('text-mobile-support text-neutral-600');
    expect(cn('text-3xs text-white')).toBe('text-3xs text-white');
  });

  it('two sizes: the last one wins (custom and built-in alike)', () => {
    expect(cn('text-mobile-label', 'text-mobile-body')).toBe('text-mobile-body');
    expect(cn('text-sm', 'text-mobile-support')).toBe('text-mobile-support');
    expect(cn('text-mobile-support', 'text-2xs')).toBe('text-2xs');
  });

  it('two colours: the last one wins', () => {
    expect(cn('text-mobile-label text-neutral-600', 'text-charcoal')).toBe('text-mobile-label text-charcoal');
  });

  it('merges control colours within each state, preserving outline width and offset', () => {
    expect(cn('text-ink disabled:text-ink disabled:bg-primary', 'disabled:text-disabled-fg disabled:bg-disabled-bg'))
      .toBe('text-ink disabled:text-disabled-fg disabled:bg-disabled-bg');
    expect(cn('focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink', 'focus-visible:outline-focus'))
      .toBe('focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus');
    expect(cn('outline-focus', 'outline-focus-chrome')).toBe('outline-focus-chrome');
  });

  it('merges the tracking tokens', () => {
    expect(cn('tracking-label', 'tracking-eyebrow')).toBe('tracking-eyebrow');
    expect(cn('tracking-eyebrow', 'tracking-tight')).toBe('tracking-tight');
  });
});
