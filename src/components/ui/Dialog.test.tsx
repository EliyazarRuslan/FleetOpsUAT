// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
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

describe('Dialog layout', () => {
  it('caps a bottom sheet on phones and desktop', () => {
    renderDialog({ variant: 'sheet-bottom', header: 'Add job' });
    expect(screen.getByRole('dialog')).toHaveClass('max-h-[92dvh]', 'sm:max-h-[90dvh]', 'flex', 'flex-col');
  });

  it('scrolls the body between fixed bands and leaves room for focus rings', () => {
    renderDialog({ header: 'Add job', footer: 'Actions' });
    const body = screen.getByTestId('dialog-body');
    expect(body).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto', 'overscroll-contain', 'p-1', '-m-1');
    expect(body).toContainElement(screen.getByText('Inside'));
    expect(screen.getByRole('dialog')).toHaveClass('overflow-hidden');
    expect(screen.getByRole('button', { name: 'Close' }).parentElement).toHaveClass('shrink-0');
    expect(screen.getByText('Actions')).toHaveClass('shrink-0');
  });

  it('sizes the close target to 44px on phones and 36px on desktop', () => {
    renderDialog({ header: 'Add job' });
    expect(screen.getByRole('button', { name: /close/i })).toHaveClass('size-11', 'sm:size-9', 'focus-visible:outline-focus');
  });

  it('uses the overlay shadow and the container radius', () => {
    renderDialog({ header: 'Add job' });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('shadow-[var(--shadow-overlay)]', 'rounded-lg');
    expect(dialog.className).not.toMatch(/shadow-2xl|rounded-2xl/);
  });
});
