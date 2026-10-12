// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import NewJobForm from './NewJobForm';

vi.mock('../_lib/useCurrentUserName', () => ({ useCurrentUserName: () => 'Test User' }));

afterEach(cleanup);

function renderRow() {
  const onClose = vi.fn();
  render(
    <table>
      <tbody>
        <NewJobForm date="2026-10-12" timeSlot="0930" currentCount={0} onClose={onClose} onCreated={() => {}} />
      </tbody>
    </table>,
  );
  return onClose;
}

describe('NewJobForm inline row', () => {
  it('focuses the vehicle number on open', () => {
    renderRow();
    expect(document.activeElement).toBe(screen.getByLabelText('Vehicle Number'));
  });

  it('Escape cancels the row', () => {
    const onClose = renderRow();
    fireEvent.keyDown(screen.getByLabelText('Company'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
