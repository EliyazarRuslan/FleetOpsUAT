// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../../_lib/earlyJobs', () => ({
  useEarlyJobs: () => ({ data: { amount: 25, cutoff: '08:30', items: [{ jobId: 'J1', state: 'EARNED' }] } }),
}));
vi.mock('./useEarlyJobRows', () => ({
  useEarlyJobRows: () => ({ isBusy: () => false, act: vi.fn(), pending: null, close: vi.fn(), confirm: vi.fn() }),
}));
vi.mock('./EarlyJobRow', () => ({ default: () => <li>row</li> }));
vi.mock('./EarlyJobReasonDialog', () => ({ default: () => null }));

import EarlyJobClaimNote from './EarlyJobClaimNote';

afterEach(cleanup);

describe('EarlyJobClaimNote', () => {
  it('keeps its amber framed look by default (completed-case drawer is not a flat page)', () => {
    render(<EarlyJobClaimNote jobId="J1" canDecide={false} />);
    const note = screen.getByText(/Early Job · SGD 25\.00/).parentElement as HTMLElement;
    expect(note.className).toContain('rounded-lg');
    expect(note.className).toContain('border border-[color-mix(in_srgb,var(--status-warning-fg)_25%,transparent)]');
    expect(note.className).toContain('overflow-hidden');
  });

  it('carries the flat hook so a flat page renders it as an amber band', () => {
    render(<EarlyJobClaimNote jobId="J1" canDecide={false} />);
    const note = screen.getByText(/Early Job · SGD 25\.00/).parentElement as HTMLElement;
    expect(note.classList.contains('flat-early-note')).toBe(true);
  });
});
