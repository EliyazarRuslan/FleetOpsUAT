// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Dialog from './Dialog';

afterEach(cleanup);

function renderDialog(props: Partial<React.ComponentProps<typeof Dialog>> = {}) {
  const onClose = vi.fn();
  render(
    <Dialog isOpen onClose={onClose} ariaLabel="Test dialog" {...props}>
      <button type="button">Inside</button>
    </Dialog>,
  );
  return onClose;
}

describe('Dialog closing', () => {
  it('moves focus inside the panel on open', () => {
    renderDialog();
    expect(document.activeElement).toBe(screen.getByText('Inside'));
  });
  it('closes on Escape while focus is inside the panel', () => {
    const onClose = renderDialog();
    fireEvent.keyDown(screen.getByText('Inside'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('closes on a click outside the panel', () => {
    const onClose = renderDialog();
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('ignores clicks inside the panel', () => {
    const onClose = renderDialog();
    fireEvent.click(screen.getByText('Inside'));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('keeps backdrop clicks blocked when asked', () => {
    const onClose = renderDialog({ blockBackdropClose: true });
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Dialog focus trap', () => {
  it('cycles Tab from the last focusable back to the first', () => {
    render(
      <Dialog isOpen onClose={() => {}} ariaLabel="Trap">
        <button type="button">First</button>
        <button type="button">Last</button>
      </Dialog>,
    );
    const last = screen.getByText('Last');
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByText('First'));
  });
});
