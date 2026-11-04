/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import VoucherSectionCard from './VoucherSectionCard';

afterEach(cleanup);

const open = getVoucherTemplate('ccr-st-rental-commercial').sections.find((s) => s.key === 'open')!;
const data = { 'open.hirer': 'Tan Ah Kow', 'open.mileageOut': 1200 };

describe('VoucherSectionCard — locked leg', () => {
  it('renders a signed leg read-only with the "Signed — locked" note', () => {
    render(<VoucherSectionCard section={open} index={1} data={data} onChange={vi.fn()} onChangeMany={vi.fn()} stage="done" locked />);
    expect(screen.getByText('Signed — locked.')).toBeInTheDocument();
    expect(screen.getByText('Tan Ah Kow')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'All OK' })).toBeNull();
  });

  it('an unlocked leg stays editable, without the note', () => {
    render(<VoucherSectionCard section={open} index={1} data={data} onChange={vi.fn()} stage="active" />);
    expect(screen.queryByText('Signed — locked.')).toBeNull();
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
  });

  it('a finished (read-only) voucher does not repeat the note on every leg', () => {
    render(<VoucherSectionCard section={open} index={1} data={data} onChange={vi.fn()} readOnly locked />);
    expect(screen.queryByText('Signed — locked.')).toBeNull();
  });
});

describe('VoucherSectionCard — fieldsSlot', () => {
  it('renders the slot instead of the generic fields', () => {
    render(
      <VoucherSectionCard section={open} index={1} data={data} onChange={vi.fn()} stage="active" fieldsSlot={<p>custom grid</p>} />,
    );
    expect(screen.getByText('custom grid')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('a folded section renders neither the slot nor the fields', () => {
    render(
      <VoucherSectionCard section={open} index={1} data={data} onChange={vi.fn()} stage="upcoming" fieldsSlot={<p>custom grid</p>} />,
    );
    expect(screen.queryByText('custom grid')).toBeNull();
  });
});
