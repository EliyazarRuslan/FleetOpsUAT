/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoucherField } from '@/lib/vehicleVouchers/types';
import VoucherFieldInput from './VoucherFieldInput';

afterEach(cleanup);

const tools: VoucherField = {
  key: 'tools', label: 'Tools', kind: 'selectDetail', options: ['Yes', 'No'], flagged: ['No'], detailOn: 'flagged', detailLabel: 'Missing pieces',
};

function show(value: string, detail: string) {
  render(<VoucherFieldInput field={tools} value={value} detail={detail} onChange={vi.fn()} onDetailChange={vi.fn()} readOnly />);
}

describe('VoucherFieldInput — read-only detail', () => {
  it('shows the detail of a flagged answer', () => {
    show('No', 'jack');
    expect(screen.getByText('No — jack')).toBeInTheDocument();
  });

  it('hides a stale detail once the answer is a good one', () => {
    show('Yes', 'jack');
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.queryByText(/jack/)).toBeNull();
  });

  it('hides a blank detail', () => {
    show('No', '   ');
    expect(screen.getByText('No')).toBeInTheDocument();
  });
});
