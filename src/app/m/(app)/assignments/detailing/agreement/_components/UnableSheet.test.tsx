/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UnableSheet from './UnableSheet';

afterEach(cleanup);

const confirm = () => screen.getByRole('button', { name: 'Confirm' });

describe('UnableSheet', () => {
  it('needs a reason before Confirm', () => {
    const onConfirm = vi.fn();
    render(<UnableSheet open onCancel={vi.fn()} onConfirm={onConfirm} />);
    expect(screen.getByRole('radio', { name: 'Customer refused to sign' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Person who can sign is not here' })).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Person who can sign is not here' }));
    fireEvent.click(confirm());
    expect(onConfirm).toHaveBeenCalledWith('signatory_absent', '');
  });

  it('Other needs a note', () => {
    const onConfirm = vi.fn();
    render(<UnableSheet open onCancel={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Other' }));
    expect(screen.getByText('Add a note for Other.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(confirm()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Company chop missing ' } });
    fireEvent.click(confirm());
    expect(onConfirm).toHaveBeenCalledWith('other', 'Company chop missing');
  });

  it('Cancel closes; busy holds both buttons', () => {
    const onCancel = vi.fn();
    const { rerender } = render(<UnableSheet open onCancel={onCancel} onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
    rerender(<UnableSheet open busy onCancel={onCancel} onConfirm={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Other' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
