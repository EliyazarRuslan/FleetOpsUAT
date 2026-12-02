/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SignatureSlot } from '@/lib/vehicleVouchers/types';
import SignatureSlotCard from './SignatureSlotCard';

vi.mock('@/components/mobile/SignaturePad', () => ({
  default: ({ onChange }: { onChange: (b: Blob | null) => void }) => (
    <button type="button" onClick={() => onChange(new Blob(['x'], { type: 'image/png' }))}>
      draw
    </button>
  ),
}));

afterEach(cleanup);

const customer: SignatureSlot = { key: 'cust-in-customer', label: 'Customer', signer: 'CUSTOMER', required: true };
const staff: SignatureSlot = { key: 'cust-in-staff', label: 'Staff', signer: 'STAFF', required: true };

function renderCard(slot: SignatureSlot, extra: Partial<React.ComponentProps<typeof SignatureSlotCard>> = {}) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  render(<SignatureSlotCard slot={slot} ccrName="Tan Ah Kow" onConfirm={onConfirm} {...extra} />);
  return onConfirm;
}

const nameBox = () => screen.getByLabelText('Name in full') as HTMLInputElement;

describe('SignatureSlotCard — customer not present', () => {
  it('shows a "Customer not present" checkbox on the customer slot only', () => {
    renderCard(customer);
    expect(screen.getByRole('checkbox', { name: 'Customer not present' })).not.toBeChecked();
    cleanup();
    renderCard(staff, { defaultName: 'Tan Ah Kow' });
    expect(screen.queryByRole('checkbox', { name: 'Customer not present' })).toBeNull();
  });

  it('ticking sets the signed-by name and locks it; unticking restores the typed name', () => {
    renderCard(customer);
    fireEvent.change(nameBox(), { target: { value: 'Mr Lim' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer not present' }));
    expect(nameBox().value).toBe('Customer not present — signed by Tan Ah Kow');
    expect(nameBox()).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer not present' }));
    expect(nameBox().value).toBe('Mr Lim');
    expect(nameBox()).not.toHaveAttribute('readonly');
  });

  it('confirm sends the absent-signer name', async () => {
    const onConfirm = renderCard(customer);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer not present' }));
    fireEvent.click(screen.getByText('draw'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm signature' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toBe('Customer not present — signed by Tan Ah Kow');
  });

  it('keeps the name within 200 characters by cutting the CCR name, never the prefix', () => {
    renderCard(customer, { ccrName: 'A'.repeat(300) });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer not present' }));
    expect(nameBox().value).toHaveLength(200);
    expect(nameBox().value.startsWith('Customer not present — signed by A')).toBe(true);
  });

  it('disables the checkbox, with a hint, when no CCR name is known', () => {
    renderCard(customer, { ccrName: '' });
    expect(screen.getByRole('checkbox', { name: 'Customer not present' })).toBeDisabled();
    expect(screen.getByText(/name is not available/)).toBeInTheDocument();
  });

  it('M1: the hint is the disabled checkbox\'s description', () => {
    renderCard(customer, { ccrName: '' });
    expect(screen.getByRole('checkbox', { name: 'Customer not present' })).toHaveAccessibleDescription(/name is not available/);
  });

  it('M1: no hint, no description, when the CCR name is known', () => {
    renderCard(customer);
    expect(screen.getByRole('checkbox', { name: 'Customer not present' })).not.toHaveAttribute('aria-describedby');
  });

  it('V3: not present → the name shows in a read-only box that wraps (no clipping at 390px), sent unchanged', async () => {
    const onConfirm = renderCard(customer, { ccrName: 'Guide Demo Customer Care Representative' });
    expect(nameBox().tagName).toBe('INPUT');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer not present' }));
    const box = nameBox() as unknown as HTMLTextAreaElement;
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveAttribute('readonly');
    expect(box.value).toBe('Customer not present — signed by Guide Demo Customer Care Representative');
    // Enough lines for the whole name even where the browser cannot size it to its content.
    expect(box.rows).toBeGreaterThanOrEqual(3);
    fireEvent.click(screen.getByText('draw'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm signature' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toBe('Customer not present — signed by Guide Demo Customer Care Representative');
  });
});
