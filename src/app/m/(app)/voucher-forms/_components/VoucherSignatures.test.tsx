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
