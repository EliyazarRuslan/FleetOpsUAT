// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SigningActions from './SigningActions';
import type { SigningSummary } from './types';

afterEach(cleanup);

const row = (o: Partial<SigningSummary> = {}): SigningSummary => ({
  id: 's1', status: 'signed', stampStatus: 'done', originalUrl: '/api/uploads/p1', originalFilename: 'Agreement.pdf',
  pageCount: 2, signPage: 2, box: null, signerName: 'Tan Ah Kow', signerDesignation: 'Director', signerId: 'XXXXX123A',
  witnessName: 'CCR One', signedAt: '2026-12-17T01:00:00Z', signedUrl: '/api/uploads/p2', unableReason: null,
  unableNote: null, voidReason: null, voidedAt: null, replacedById: null, updatedAt: '2026-12-17T00:00:00Z', createdAt: '2026-12-17T00:00:00Z', ...o,
});

function setup(signing: SigningSummary, perms = { canUpload: true, canVoid: true }) {
  const props = { onPlace: vi.fn(), onReplace: vi.fn(), onVoid: vi.fn(), onRetry: vi.fn() };
  render(<SigningActions signing={signing} {...perms} {...props} />);
  return props;
}

describe('SigningActions', () => {
  it('voids only with a reason of at least 3 characters', () => {
    const { onVoid } = setup(row());
    fireEvent.click(screen.getByRole('button', { name: 'Void' }));
    const confirm = screen.getAllByRole('button', { name: 'Void' }).at(-1)!;
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'no' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Wrong customer' } });
    fireEvent.click(confirm);
    expect(onVoid).toHaveBeenCalledWith('Wrong customer', expect.any(Function));
  });

  it('shows masked id and both downloads once signed', () => {
    setup(row());
    expect(screen.getByText('Signed by Tan Ah Kow')).toBeInTheDocument();
    expect(screen.getByText('Director · XXXXX123A')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download signed' })).toHaveAttribute('href', '/api/uploads/p2');
    expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute('href', '/api/uploads/p1');
  });

  it('offers Retry when stamping failed', () => {
    const { onRetry } = setup(row({ stampStatus: 'failed', signedUrl: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Download signed' })).not.toBeInTheDocument();
  });

  it('offers Replace while awaiting, and no Void', () => {
    const { onReplace } = setup(row({ status: 'awaiting', stampStatus: null, signedUrl: null }));
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument();
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Replace PDF' }));
    expect(click).toHaveBeenCalled();
    const file = new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onReplace).toHaveBeenCalledWith(file);
  });

  it('offers Place signature box while placing', () => {
    const { onPlace } = setup(row({ status: 'placing', stampStatus: null, signedUrl: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Place signature box' }));
    expect(onPlace).toHaveBeenCalled();
  });

  it('hides actions without permission', () => {
    setup(row({ status: 'unable', unableReason: 'other', unableNote: 'Hirer abroad' }), { canUpload: false, canVoid: false });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Agreement unsigned — Other')).toBeInTheDocument();
    expect(screen.getByText('Hirer abroad')).toBeInTheDocument();
  });

  it('keeps the void dialog and its reason open until the void succeeds', () => {
    const { onVoid } = setup(row());
    fireEvent.click(screen.getByRole('button', { name: 'Void' }));
    const reason = screen.getByLabelText(/Reason/);
    expect(reason).toHaveAttribute('maxLength', '300');
    fireEvent.change(reason, { target: { value: 'Wrong customer' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Void' }).at(-1)!);
    expect(screen.getByLabelText(/Reason/)).toHaveValue('Wrong customer');
    act(() => onVoid.mock.calls[0][1]());
    expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument();
  });

  it('words the void for an unsigned agreement', () => {
    setup(row({ status: 'unable', unableReason: 'refused', signedUrl: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Void' }));
    expect(screen.getByText(/The unsigned record stays in the audit trail/)).toBeInTheDocument();
  });
});

it('shows preparing PDF and offers Retry only once pending is stale', () => {
  vi.useFakeTimers();
  try {
    setup(row({ stampStatus: 'pending', signedUrl: null, updatedAt: new Date().toISOString() }));
    expect(screen.getByText(/Signed by Tan Ah Kow — preparing PDF/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(59_999));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});
