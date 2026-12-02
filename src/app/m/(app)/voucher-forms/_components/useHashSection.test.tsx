/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { sectionAnchorId, sectionKeyOfHash } from './voucherLegs';
import { useVoucherTabs } from './voucherTabs';

const exchange = getVoucherTemplate('exchange-passenger');

/** The editor's shape: a tab bar value, and every section card with its anchor id, hidden off its tab. */
function Editor({ template }: { template: VoucherTemplate | null }) {
  const tabs = useVoucherTabs(template, []);
  return (
    <main>
      <output aria-label="tab">{tabs.active}</output>
      {template?.sections.map((s) => (
        <section key={s.key} id={sectionAnchorId(s.key)} hidden={tabs.isHidden(s.key)}>
          {s.key}
        </section>
      ))}
    </main>
  );
}

let scrolled: string[];
beforeEach(() => {
  scrolled = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this.id);
  });
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('sectionKeyOfHash', () => {
  it('reads a section card anchor; anything else is null', () => {
    expect(sectionKeyOfHash('#voucher-section-repl-in')).toBe('repl-in');
    expect(sectionKeyOfHash('#sec-vehicle')).toBeNull();
    expect(sectionKeyOfHash('#voucher-section-')).toBeNull();
    expect(sectionKeyOfHash('')).toBeNull();
  });
});

describe('useVoucherTabs — opened at a stage', () => {
  it("opens the hash's stage on its vehicle tab and scrolls it into view once it renders", () => {
    window.location.hash = '#voucher-section-repl-in';
    const { rerender } = render(<Editor template={null} />);
    expect(scrolled).toEqual([]);
    rerender(<Editor template={exchange} />);
    expect(screen.getByLabelText('tab')).toHaveTextContent('repl-out');
    expect(scrolled).toEqual([sectionAnchorId('repl-in')]);
    // One shot: later renders leave the CCR where they are.
    rerender(<Editor template={exchange} />);
    expect(scrolled).toHaveLength(1);
  });

  it("the CCR's own tab pick wins over the hash", () => {
    window.location.hash = '#voucher-section-repl-in';
    function Probe() {
      const tabs = useVoucherTabs(exchange, []);
      return (
        <>
          <output aria-label="tab">{tabs.active}</output>
          <button type="button" onClick={() => tabs.select('cust-in')}>Customer vehicle</button>
        </>
      );
    }
    render(<Probe />);
    expect(screen.getByLabelText('tab')).toHaveTextContent('repl-out');
    fireEvent.click(screen.getByRole('button', { name: 'Customer vehicle' }));
    expect(screen.getByLabelText('tab')).toHaveTextContent('cust-in');
  });

  it('no section hash: the default tab, no scroll', () => {
    window.location.hash = '#elsewhere';
    render(<Editor template={exchange} />);
    expect(screen.getByLabelText('tab')).toHaveTextContent('cust-in');
    expect(scrolled).toEqual([]);
  });

  it('a section on no tab (a rental) just scrolls', () => {
    window.location.hash = '#voucher-section-close';
    render(<Editor template={getVoucherTemplate('rental-st-passenger')} />);
    expect(scrolled).toEqual([sectionAnchorId('close')]);
  });
});
