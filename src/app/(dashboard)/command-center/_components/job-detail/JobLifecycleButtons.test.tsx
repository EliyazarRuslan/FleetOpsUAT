// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobLifecycleButtons from './JobLifecycleButtons';

afterEach(cleanup);

function renderButtons(status: string, onCancel = vi.fn()) {
  render(
    <JobLifecycleButtons status={status} vehicleNumber="SBA1234X" slotLabel="0930–1000" onReopen={vi.fn()} onCancel={onCancel} />,
  );
  return onCancel;
}

describe('JobLifecycleButtons', () => {
  it('keeps Cancel out of sight — no visible Cancel button, only Reopen and the ⋮ trigger', () => {
    renderButtons('PENDING');
    expect(screen.queryByRole('button', { name: /^cancel/i })).toBeNull();
    expect(screen.getByRole('button', { name: /reopen job/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More actions for SBA1234X (0930–1000)' })).toBeTruthy();
  });

  it('offers Cancel job as a danger item in the ⋮ menu and hands off to the confirm step', () => {
    const onCancel = renderButtons('IN_PROGRESS');
    fireEvent.click(screen.getByRole('button', { name: 'More actions for SBA1234X (0930–1000)' }));
    const item = screen.getByRole('menuitem', { name: 'Cancel job SBA1234X (0930–1000)' });
    expect(item.className).toContain('status-danger');
    fireEvent.click(item);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('disables Cancel job with the reason for completed or already cancelled jobs', () => {
    renderButtons('COMPLETED');
    fireEvent.click(screen.getByRole('button', { name: /more actions/i }));
    const item = screen.getByRole('menuitem', { name: /completed jobs cannot be cancelled/i }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
  });
});
