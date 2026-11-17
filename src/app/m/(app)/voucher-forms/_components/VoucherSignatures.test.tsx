/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPEN_ACK, getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { visibleSignatureSlots } from './formHelpers';
import VoucherSignatures from './VoucherSignatures';

vi.mock('@/components/mobile/SignaturePad', () => ({ default: () => <div data-testid="pad" /> }));

afterEach(cleanup);

const rental = getVoucherTemplate('rental-st-passenger');

function renderSignatures() {
  const slots = visibleSignatureSlots(rental, []);
  return render(
    <VoucherSignatures
      slots={slots}
      signatureBySlot={new Map()}
      pendingSlots={new Set()}
      staffName="Tan Ah Kow"
      disabled={false}
      gateFor={() => undefined}
      onConfirm={vi.fn()}
    />,
  );
}

describe('VoucherSignatures — legal acknowledgement', () => {
  it('never prints the OPEN_ACK paragraph in the signature area of a rental', () => {
    const { container } = renderSignatures();
    expect(screen.getAllByTestId('pad').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain(OPEN_ACK.slice(0, 60));
  });

  it('slot entries carry no legal paragraph to render', () => {
    for (const entry of visibleSignatureSlots(rental, [])) expect(entry).not.toHaveProperty('acknowledgement');
  });
});

describe('VoucherSignatures — preview before signing', () => {
  const exchange = getVoucherTemplate('exchange-passenger');
  const signed = { slotKey: 'cust-in-customer', name: 'Lim', url: '/uploads/s.png', signedAt: '2026-11-17T02:00:00Z' };

  it('offers the preview above each stage still to sign, never above a signed one', () => {
    const preview = vi.fn((sectionKey: string) => <button type="button">Preview {sectionKey}</button>);
    render(
      <VoucherSignatures
        slots={visibleSignatureSlots(exchange, [signed])}
        signatureBySlot={new Map([[signed.slotKey, signed]])}
        pendingSlots={new Set()}
        staffName="Tan Ah Kow"
        disabled={false}
        gateFor={() => undefined}
        preview={preview}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Preview cust-in' })).toBeNull();
    expect(['cust-out', 'repl-out', 'repl-in'].map((k) => screen.getByRole('button', { name: `Preview ${k}` }))).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Preview details' })).toBeNull();
  });
});
