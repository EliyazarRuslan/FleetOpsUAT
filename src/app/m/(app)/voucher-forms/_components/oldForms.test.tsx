/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEMANTIC_TONE_CLASSES } from '@/components/ui/statusTones';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import TemplatePicker from './TemplatePicker';
import VoucherFormRow from './VoucherFormRow';
import { oldFormTitle } from './voucherList';

const flag = vi.hoisted(() => ({ on: true }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => flag.on }));
// The picker reads the pre-open config; this file is about the forms with pre-open off.
vi.mock('./preopen/usePreopenConfig', () => ({ usePreopenConfig: () => ({ schemaReady: false }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  flag.on = true;
});

const form = (over: Partial<VehicleVoucherForm>): VehicleVoucherForm => ({
  id: 7,
  voucherNo: 'VF-000007',
  voucherType: 'rental-st-passenger',
  status: 'DRAFT',
  jobId: null,
  vehicleNumber: 'GBA1234X',
  company: 'Acme Logistics',
  formData: {},
  signatures: [],
  pdfUrl: null,
  createdByName: null,
  createdAt: '2026-10-10T02:00:00Z',
  updatedAt: null,
  signedAt: null,
  ...over,
});

describe('old-form voucher rows', () => {
  it('a row on a removed form is labelled "Old form" (neutral) and keeps a readable title', () => {
    render(<VoucherFormRow form={form({ voucherType: 'swop-passenger' })} />);
    const badge = screen.getByText('Old form').closest('span');
    expect(badge).toHaveClass(...SEMANTIC_TONE_CLASSES.neutral.split(' '));
    expect(screen.getByText('Vehicle Exchange Form (old)')).toBeInTheDocument();
  });

  it('a row on a current form is not labelled old', () => {
    render(<VoucherFormRow form={form({})} />);
    expect(screen.queryByText('Old form')).toBeNull();
    expect(screen.getByText('Short-Term Rental Voucher — Passenger Vehicle')).toBeInTheDocument();
  });

  it.each([
    ['swop-commercial', 'Vehicle Exchange Form (old)'],
    ['ccr-lt-rental-passenger', 'Rental Voucher (old)'],
    ['spare-key-undertaking', 'Voucher (old)'],
    ['cce-checklist-van', 'Voucher (old)'],
  ])('%s → %s', (voucherType, title) => {
    expect(oldFormTitle(voucherType)).toBe(title);
  });
});

describe('TemplatePicker', () => {
  it('vehicle condition off: says so and offers no forms', () => {
    flag.on = false;
    render(<TemplatePicker onPick={vi.fn()} />);
    expect(screen.getByText('Voucher forms need vehicle condition to be switched on.')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('vehicle condition on: the three forms', () => {
    render(<TemplatePicker onPick={vi.fn()} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Short-Term Rental'), expect.stringContaining('Long-Term Rental'), expect.stringContaining('Vehicle Exchange'),
    ]);
  });
});
