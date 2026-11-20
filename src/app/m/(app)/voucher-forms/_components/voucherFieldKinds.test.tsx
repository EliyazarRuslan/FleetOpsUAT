/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherFieldValue } from '@/lib/vehicleVouchers/types';
import VoucherFieldInput from './VoucherFieldInput';

afterEach(cleanup);

const close = getVoucherTemplate('rental-lt-passenger').sections[2];
const field = close.fields.find((x) => x.key === 'carJackTools')!;

function renderField(value: VoucherFieldValue, hint?: { text: string; flagged: boolean }) {
  return render(<VoucherFieldInput field={field} value={value} detail="" onChange={vi.fn()} onDetailChange={vi.fn()} hint={hint} />);
}

describe('select row with a flagged choice', () => {
  it('marks the flagged chip and shows the detail prompt', () => {
    renderField('No');
    expect(screen.getByRole('button', { name: 'No' })).toHaveAttribute('data-flagged', 'true');
    expect(screen.getByPlaceholderText(field.detailLabel!)).toBeInTheDocument();
  });
  it('shows no detail and no flagged chip on a good choice', () => {
    const { container } = renderField('Yes');
    expect(screen.queryByPlaceholderText(field.detailLabel!)).toBeNull();
    expect(container.querySelector('[data-flagged]')).toBeNull();
  });
  it('groups the chips under the row label so a row can be addressed by name', () => {
    renderField('Yes');
    const group = screen.getByRole('group', { name: field.label });
    expect(group).toContainElement(screen.getByRole('button', { name: 'Yes' }));
    expect(group).toContainElement(screen.getByRole('button', { name: 'No' }));
  });
  it('renders the open-vs-close hint under the label', () => {
    renderField('No', { text: 'At open: Yes', flagged: true });
    expect(screen.getByText('At open: Yes')).toBeInTheDocument();
  });
});

describe('label answered dot', () => {
  const staff = getVoucherTemplate('rental-lt-passenger').sections[1].fields.find((x) => x.key === 'staff')!;
  const dot = (value: VoucherFieldValue) => {
    const { container } = render(<VoucherFieldInput field={staff} value={value} detail="" onChange={vi.fn()} onDetailChange={vi.fn()} />);
    return container.querySelector('[data-answered]');
  };
  it('is unanswered for whitespace only', () => {
    expect(dot('   ')).toHaveAttribute('data-answered', 'false');
  });
  it('is answered for real text', () => {
    expect(dot('Ali')).toHaveAttribute('data-answered', 'true');
  });
});
