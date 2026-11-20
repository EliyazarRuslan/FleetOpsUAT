/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StageIssuedSheet from './StageIssuedSheet';

vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), mobileApi: { get: vi.fn(async () => ({ sections: [] })), post: vi.fn() } }));

afterEach(cleanup);

function renderSheet(over: Partial<Parameters<typeof StageIssuedSheet>[0]> = {}) {
  const props = { voucherId: 42, voucherNo: 'VF-000042', stageLabel: 'Form 1 · Customer vehicle · Check-in', final: false, queued: false, onContinue: vi.fn(), onDone: vi.fn(), ...over };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StageIssuedSheet {...props} />
    </QueryClientProvider>,
  );
  return props;
}

describe('StageIssuedSheet', () => {
  it('a stage signed while others stay open: named by its stage, Continue, the PDF and the customer copy', async () => {
    const props = renderSheet();
    const sheet = await screen.findByRole('dialog', { name: 'Form 1 · Customer vehicle · Check-in signed' });
    expect(within(sheet).getByText(/VF-000042 stays open/)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'View PDF' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: 'Send the PDF to the customer' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Done' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    expect(props.onContinue).toHaveBeenCalledTimes(1);
  });

  it('the close control keeps the CCR on the voucher (same as Continue)', async () => {
    const props = renderSheet({ final: true });
    const sheet = await screen.findByRole('dialog', { name: 'Voucher generated' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(props.onContinue).toHaveBeenCalledTimes(1);
    expect(props.onDone).not.toHaveBeenCalled();
  });
});
