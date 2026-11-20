/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoucherFamily } from '@/lib/vehicleVouchers/families';
import TemplatePicker from './TemplatePicker';

// The schema-ready signal comes from the mobile pre-open config (Task 2.3).
const config = vi.hoisted(() => ({ schemaReady: true }));
vi.mock('./preopen/usePreopenConfig', () => ({
  usePreopenConfig: () => ({ tyreMaxAgeYears: 5, treadReplaceMm: 3, legalTreadMm: 1.6, schemaReady: config.schemaReady }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  config.schemaReady = true;
});

/** The three forms every CCR is offered, in picker order. */
const THREE_FORMS = ['rental-st', 'rental-lt', 'exchange'];

function stubFlags(preopen: boolean, condition: boolean): void {
  vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', preopen ? 'true' : '');
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', condition ? 'true' : '');
}

/** Click every tile in rendered order and collect the form each one picks. */
function renderedIds(): string[] {
  const picked: VoucherFamily[] = [];
  render(<TemplatePicker onPick={(f) => picked.push(f)} />);
  for (const button of screen.queryAllByRole('button')) fireEvent.click(button);
  return picked.map((f) => f.id);
}

describe('TemplatePicker — pre-open gate', () => {
  it('pre-open off: exactly the three forms', () => {
    stubFlags(false, true);
    expect(renderedIds()).toEqual(THREE_FORMS);
    expect(screen.queryByText('Pre-Open Check')).toBeNull();
  });

  it.each([false, true])('vehicle condition off (pre-open %s): no form is offered at all', (preopen) => {
    stubFlags(preopen, false);
    expect(renderedIds()).toEqual([]);
    expect(screen.queryByText('Pre-Open Check')).toBeNull();
  });

  it('both public flags on and the schema ready: "Pre-Open Check" is offered once, after the three forms', () => {
    stubFlags(true, true);
    expect(renderedIds()).toEqual([...THREE_FORMS, 'pre-open']);
    expect(screen.getAllByText('Pre-Open Check')).toHaveLength(1);
  });

  it('both public flags on but the schema is not ready (or unknown): exactly the three forms', () => {
    stubFlags(true, true);
    config.schemaReady = false;
    expect(renderedIds()).toEqual(THREE_FORMS);
    expect(screen.queryByText('Pre-Open Check')).toBeNull();
  });
});
