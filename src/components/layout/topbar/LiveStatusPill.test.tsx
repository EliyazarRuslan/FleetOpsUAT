// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LiveStatusPill } from './LiveStatusPill';
import { setSocketStatus } from '@/hooks/useSocketStatus';

afterEach(() => { cleanup(); setSocketStatus('connecting'); });

describe('LiveStatusPill', () => {
  it.each([
    ['connecting', 'Connecting…'],
    ['connected', 'Live'],
    ['reconnecting', 'Reconnecting…'],
    ['offline', 'Offline'],
  ] as const)('%s → %s', (status, label) => {
    render(<LiveStatusPill />);
    act(() => setSocketStatus(status));
    const pill = screen.getByRole('status');
    expect(pill.textContent).toContain(label);
  });
  it('is silent to screen readers while reconnecting', () => {
    render(<LiveStatusPill />);
    act(() => setSocketStatus('reconnecting'));
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('off');
    act(() => setSocketStatus('connected'));
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
  });
});
