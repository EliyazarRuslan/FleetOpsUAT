/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AmendClaimSheet from './AmendClaimSheet';

afterEach(cleanup);

describe('AmendClaimSheet', () => {
  it('requires a changed count and a 10+ char reason, then submits', () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AmendClaimSheet open current={{ numberOfDetail: 1 }} onClose={() => {}} onSubmit={onSubmit} submitting={false} error={null} />);
    const save = screen.getByRole('button', { name: /save amendment/i });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/no\. of detail/i), { target: { value: '2' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/reason for change/i), { target: { value: 'customer added a second car' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledWith({ numberOfDetail: 2, changeReason: 'customer added a second car' });
  });

  it('counts the characters still needed, then the length used', () => {
    render(<AmendClaimSheet open current={{ numberOfDetail: 1 }} onClose={() => {}} onSubmit={vi.fn()} submitting={false} error={null} />);
    fireEvent.change(screen.getByLabelText(/reason for change/i), { target: { value: 'too shor' } });
    expect(screen.getByText('2 more characters needed')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/reason for change/i), { target: { value: 'customer added a second car' } });
    expect(screen.getByText('27/500')).toBeInTheDocument();
  });

  it('shows a server error inline', () => {
    render(<AmendClaimSheet open current={{ numberOfDetail: 1 }} onClose={() => {}} onSubmit={vi.fn()} submitting={false} error="This report was already amended" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/already amended/);
  });

  it('renders nothing when closed', () => {
    const { container } = render(<AmendClaimSheet open={false} current={{ numberOfDetail: 1 }} onClose={() => {}} onSubmit={vi.fn()} submitting={false} error={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
