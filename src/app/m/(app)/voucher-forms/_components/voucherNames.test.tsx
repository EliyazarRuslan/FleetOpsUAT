/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import TemplatePicker from './TemplatePicker';
import VoucherFormRow from './VoucherFormRow';
import { splitVoucherForms, VOUCHER_FORM_STATUS } from './voucherList';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const form = (over: Partial<VehicleVoucherForm>): VehicleVoucherForm =>
  ({
    id: 7,
    voucherNo: 'VF-000007',
    voucherType: VOUCHER_TEMPLATES[0].id,
    status: 'DRAFT',
    vehicleNumber: 'GBA1234X',
    company: 'Acme Logistics',
    formData: {},
    signatures: [],
    pdfUrl: null,
    createdAt: '2026-10-10T02:00:00Z',
    ...over,
  }) as VehicleVoucherForm;

describe('voucher names render in full', () => {
  it('shows every template title in the picker without truncation', () => {
    // The picker reads the pre-open config query (disabled with the flag off).
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { container } = render(<TemplatePicker onPick={vi.fn()} />, { wrapper });
    for (const t of VOUCHER_TEMPLATES) {
      expect(screen.getAllByText(t.title).length).toBeGreaterThan(0);
    }
    expect(container.querySelector('.truncate')).toBeNull();
    expect(container.querySelector('[class*="line-clamp"]')).toBeNull();
  });

  it('shows the full template name on a voucher row, wrapped not cut off', () => {
    const { container } = render(<VoucherFormRow form={form({})} />);
    const title = screen.getByText(VOUCHER_TEMPLATES[0].title);
    expect(title).toHaveClass('break-words');
    expect(container.querySelector('.truncate')).toBeNull();
    expect(screen.getByText(VOUCHER_FORM_STATUS.DRAFT.label)).toBeInTheDocument();
  });
});

describe('splitVoucherForms', () => {
  it('lists drafts to continue before issued and void vouchers', () => {
    const { drafts, finished } = splitVoucherForms([
      form({ id: 1, status: 'SIGNED' }),
      form({ id: 2, status: 'DRAFT' }),
      form({ id: 3, status: 'VOID' }),
    ]);
    expect(drafts.map((f) => f.id)).toEqual([2]);
    expect(finished.map((f) => f.id)).toEqual([1, 3]);
  });

  it('never calls a draft issued', () => {
    expect(VOUCHER_FORM_STATUS.DRAFT.label).toMatch(/not issued/);
  });
});
