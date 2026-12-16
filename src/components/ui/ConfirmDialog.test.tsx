// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ConfirmDialog from './ConfirmDialog';

afterEach(cleanup);

const base = { open: true, onClose: () => undefined, title: 'Resolve case · SBA1234A', confirmLabel: 'Resolve case' };

describe('ConfirmDialog', () => {
  it('confirms straight away when no reason or typed phrase is required', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resolve case' }));
    expect(onConfirm).toHaveBeenCalledWith({ reason: '' });
  });

  it('requires a reason and passes the trimmed text to onConfirm', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} onConfirm={onConfirm} reason={{ label: 'Reason' }} />);
    const confirm = screen.getByRole('button', { name: 'Resolve case' });
    expect(confirm).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '  Customer fixed it  ' } });
    expect(confirm).toHaveProperty('disabled', false);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith({ reason: 'Customer fixed it' });
  });

  it('holds the action until the reason reaches minLength', () => {
    render(<ConfirmDialog {...base} onConfirm={vi.fn()} reason={{ label: 'Reason', minLength: 10 }} />);
    const confirm = screen.getByRole('button', { name: 'Resolve case' });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: '  too short ' } });
    expect(confirm).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'long enough now' } });
    expect(confirm).toHaveProperty('disabled', false);
    expect(screen.getByText('At least 10 characters')).toBeTruthy();
  });

  it('only enables the action once the exact phrase is typed', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} variant="danger" onConfirm={onConfirm} typedConfirmation="WIPE" />);
    const confirm = screen.getByRole('button', { name: 'Resolve case' });
    const input = screen.getByLabelText('Type WIPE to confirm');
    fireEvent.change(input, { target: { value: 'wipe' } });
    expect(confirm).toHaveProperty('disabled', true);
    fireEvent.change(input, { target: { value: 'WIPE' } });
    expect(confirm).toHaveProperty('disabled', false);
  });

  it('renders extra content such as a message preview', () => {
    render(<ConfirmDialog {...base} onConfirm={() => undefined}><p>Preview text</p></ConfirmDialog>);
    expect(screen.getByText('Preview text')).toBeTruthy();
  });
});

it('keeps the confirmation actions outside the scrolling fields and the reason multiline', () => {
  render(<ConfirmDialog {...base} onConfirm={vi.fn()} reason={{ label: 'Reason' }} typedConfirmation="WIPE" />);
  const input = screen.getByLabelText('Type WIPE to confirm');
  const reason = screen.getByLabelText('Reason');
  expect(input).toHaveClass('h-10', 'border-[var(--color-control-border)]', 'focus-visible:outline-focus');
  expect(reason).toHaveClass('border-[var(--color-control-border)]', 'focus-visible:outline-focus');
  expect(reason).not.toHaveClass('h-10');
  const body = screen.getByTestId('dialog-body');
  expect(screen.getByRole('dialog')).toHaveClass('overflow-y-auto', 'dashboard:overflow-hidden');
  expect(body).toHaveClass('contents', 'dashboard:block', 'dashboard:overflow-y-auto');
  expect(body).toContainElement(input);
  expect(body).not.toContainElement(screen.getByRole('button', { name: 'Resolve case' }));
});
