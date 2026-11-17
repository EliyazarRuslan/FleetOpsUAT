/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import OldFormNotice from './OldFormNotice';

const pdf = vi.hoisted(() => ({ open: vi.fn(async () => undefined) }));
vi.mock('./openPdf', () => ({ openVoucherPdf: pdf.open }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const oldForm = (over: Partial<VehicleVoucherForm>): VehicleVoucherForm => ({
  id: 12,
  voucherNo: 'VF-000012',
  voucherType: 'ccr-st-rental-commercial',
  status: 'DRAFT',
  jobId: null,
  vehicleNumber: 'GBA1234X',
  company: null,
  formData: { 'open.hirer': 'Tan' },
  signatures: [],
  pdfUrl: null,
  createdByName: 'CCR Tan',
  createdAt: '2026-10-10T02:00:00Z',
  updatedAt: null,
  signedAt: null,
  ...over,
});

const CANNOT_CONTINUE = "This voucher was started on an old form and can't be continued. Start a new one.";

describe('OldFormNotice', () => {
  it('a draft: says it cannot be continued and links to start a new voucher', () => {
    render(<OldFormNotice form={oldForm({})} />);
    expect(screen.getByText(CANNOT_CONTINUE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /new voucher/i })).toHaveAttribute('href', '/m/voucher-forms');
    expect(screen.queryByRole('button', { name: 'Open PDF' })).toBeNull();
    expect(screen.getByText('Rental Voucher (old)')).toBeInTheDocument();
  });

  it('signed with a stored PDF: issued on an old form, opens the PDF, no notice about continuing', () => {
    render(
      <OldFormNotice
        form={oldForm({ voucherType: 'swop-passenger', status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/12/a.pdf' })}
      />,
    );
    expect(screen.getByText('Issued on an old form')).toBeInTheDocument();
    expect(screen.queryByText(CANNOT_CONTINUE)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open PDF' }));
    expect(pdf.open).toHaveBeenCalledWith(12);
  });
});
