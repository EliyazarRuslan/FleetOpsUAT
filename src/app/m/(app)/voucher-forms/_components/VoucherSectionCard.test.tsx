/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { requiredBlanks } from '@/lib/vehicleVouchers/stages';
import VoucherSectionCard from './VoucherSectionCard';

afterEach(cleanup);

const rentalTemplate = getVoucherTemplate('rental-st-commercial');
const open = rentalTemplate.sections.find((s) => s.key === 'open')!;
const data = { 'open.staff': 'Tan Ah Kow', 'open.remoteKeySet': 'Qty 2' };

describe('VoucherSectionCard — locked leg', () => {
  it('renders a signed leg read-only with the "Signed — locked" note', () => {
    render(<VoucherSectionCard template={rentalTemplate} section={open} index={1} data={data} onChange={vi.fn()} onChangeMany={vi.fn()} stage="done" locked />);
    expect(screen.getByText('Signed — locked.')).toBeInTheDocument();
    expect(screen.getByText('Tan Ah Kow')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'All OK' })).toBeNull();
  });

  it('an unlocked leg stays editable, without the note', () => {
    render(<VoucherSectionCard template={rentalTemplate} section={open} index={1} data={data} onChange={vi.fn()} stage="active" />);
    expect(screen.queryByText('Signed — locked.')).toBeNull();
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
  });

  it('a finished (read-only) voucher does not repeat the note on every leg', () => {
    render(<VoucherSectionCard template={rentalTemplate} section={open} index={1} data={data} onChange={vi.fn()} readOnly locked />);
    expect(screen.queryByText('Signed — locked.')).toBeNull();
  });
});

describe('VoucherSectionCard — fieldsSlot', () => {
  it('renders the slot instead of the generic fields', () => {
    render(
      <VoucherSectionCard template={rentalTemplate} section={open} index={1} data={data} onChange={vi.fn()} stage="active" fieldsSlot={<p>custom grid</p>} />,
    );
    expect(screen.getByText('custom grid')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('a folded section renders neither the slot nor the fields', () => {
    render(
      <VoucherSectionCard template={rentalTemplate} section={open} index={1} data={data} onChange={vi.fn()} stage="upcoming" fieldsSlot={<p>custom grid</p>} />,
    );
    expect(screen.queryByText('custom grid')).toBeNull();
  });
});

const passenger = getVoucherTemplate('rental-st-passenger');
const pOpen = passenger.sections.find((s) => s.key === 'open')!;
const pClose = passenger.sections.find((s) => s.key === 'close')!;
const pDetails = passenger.sections.find((s) => s.key === 'details')!;
const OPEN_ACK_TEXT = pOpen.acknowledgement!;

function card(section = pOpen, extra: Partial<React.ComponentProps<typeof VoucherSectionCard>> = {}) {
  return render(
    <VoucherSectionCard template={passenger} section={section} index={2} data={{}} onChange={vi.fn()} onChangeMany={vi.fn()} stage="active" {...extra} />,
  );
}

describe('VoucherSectionCard — stage card', () => {
  it('counts the required blanks, then reads Complete', () => {
    card();
    expect(screen.getByText(`${requiredBlanks(pOpen, {}).length} to go`)).toBeInTheDocument();
    expect(requiredBlanks(pOpen, {}).length).toBe(16);
    cleanup();
    const full = Object.fromEntries(pOpen.fields.filter((f) => f.required).map((f) => [`open.${f.key}`, f.kind === 'checkbox' ? true : 'x']));
    card(pOpen, { data: full });
    expect(screen.getByText('Complete')).toBeInTheDocument();
  });

  it('Now stamps the date and time together', () => {
    const onChangeMany = vi.fn();
    card(pOpen, { onChangeMany });
    fireEvent.click(screen.getByRole('button', { name: 'Now' }));
    const patch = onChangeMany.mock.calls[0][0] as Record<string, string>;
    expect(patch['open.date']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(patch['open.time']).toMatch(/^\d{2}:\d{2}$/);
  });

  it('has no Now button when read-only or on details', () => {
    card(pOpen, { readOnly: true });
    expect(screen.queryByRole('button', { name: 'Now' })).toBeNull();
    cleanup();
    card(pDetails, { stage: 'plain' });
    expect(screen.queryByRole('button', { name: 'Now' })).toBeNull();
  });

  it('shows the title with its subtitle', () => {
    card();
    expect(screen.getByText('Open rental')).toBeInTheDocument();
    expect(screen.getByText('Car handed to hirer')).toBeInTheDocument();
  });

  it('shows the short acknowledgement and never the legal paragraph', () => {
    const { container } = card();
    expect(screen.getAllByText(pOpen.screenAcknowledgement!.title).length).toBeGreaterThan(0);
    expect(screen.getByText(pOpen.screenAcknowledgement!.body)).toBeInTheDocument();
    expect(container.textContent).not.toContain(OPEN_ACK_TEXT.slice(0, 40));
  });

  it('on close, shows what open recorded and the detail box for a flagged answer', () => {
    card(pClose, { data: { 'open.carJackTools': 'Yes', 'close.carJackTools': 'No' } });
    expect(screen.getByText('At open: Yes')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Missing pieces')).toBeInTheDocument();
  });

  it('headings group the exchange stages', () => {
    const exchange = getVoucherTemplate('exchange-passenger');
    const at = (key: string) => exchange.sections.find((s) => s.key === key)!;
    const view = (key: string) =>
      render(<VoucherSectionCard template={exchange} section={at(key)} index={2} data={{}} onChange={vi.fn()} onChangeMany={vi.fn()} stage="active" />);
    view('cust-in');
    expect(screen.getByText('Form 1 · Customer vehicle')).toBeInTheDocument();
    cleanup();
    view('cust-out');
    expect(screen.queryByText(/^Form \d/)).toBeNull();
    cleanup();
    view('repl-out');
    expect(screen.getByText('Form 2 · Replacement vehicle')).toBeInTheDocument();
  });
});

describe('VoucherSectionCard — return stage the job has not reached', () => {
  const exchange = getVoucherTemplate('exchange-passenger');
  const custOut = exchange.sections.find((s) => s.key === 'cust-out')!;

  it('folds, says when it opens, and offers nothing to fill — even opened by hand', () => {
    render(
      <VoucherSectionCard template={exchange} section={custOut} index={3} data={{}} onChange={vi.fn()} onChangeMany={vi.fn()} stage="active" closedLine="Opens after RTR" conditionSlot={<p>condition</p>} />,
    );
    expect(screen.getByText('Opens after RTR')).toBeInTheDocument();
    expect(screen.queryByText('This visit')).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText('Opens after RTR — nothing can be filled here yet.')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /now/i })).toBeNull();
    expect(screen.queryByText('condition')).toBeNull();
  });

  it('without the line the same stage is the editable visit', () => {
    render(<VoucherSectionCard template={exchange} section={custOut} index={3} data={{}} onChange={vi.fn()} onChangeMany={vi.fn()} stage="active" />);
    expect(screen.getByText('This visit')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
  });
});
