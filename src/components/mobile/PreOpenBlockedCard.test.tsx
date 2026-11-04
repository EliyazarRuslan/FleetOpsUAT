// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import PreOpenBlockedCard, { PreOpenWarningNotice } from './PreOpenBlockedCard';

afterEach(cleanup);

describe('PreOpenBlockedCard', () => {
  it('renders nothing without a block', () => {
    const { container } = render(<PreOpenBlockedCard message={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('announces the block with the server message and the office as the next step', () => {
    render(<PreOpenBlockedCard message="SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Ask the office." />);
    const card = screen.getByRole('alert');
    expect(card.textContent).toContain('Pre-open QC not signed off');
    expect(card.textContent).toContain('POC-2026-00012');
    expect(card.textContent).toContain('Do not hand this vehicle out. Call the office before you continue.');
  });

  it('uses status tokens, not raw palette classes', () => {
    render(<PreOpenBlockedCard message="x" />);
    const cls = screen.getByRole('alert').className;
    expect(cls).toContain('var(--status-danger-bg)');
    expect(cls).not.toMatch(/bg-red-|text-red-|bg-white/);
  });
});

describe('PreOpenWarningNotice', () => {
  it('renders nothing without a warning', () => {
    const { container } = render(<PreOpenWarningNotice message={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the warn-mode notice as a polite status, not an alert', () => {
    render(<PreOpenWarningNotice message="SBA1234A has no pre-open check. Handed over without QC sign-off — the office has been told." />);
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('SBA1234A has no pre-open check');
    expect(note.className).toContain('var(--status-warning-bg)');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
