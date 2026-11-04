/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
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

/** Today's picker, in rendered order (rentals, exchanges, checklists, undertakings). */
const TODAY_IDS = [
  'ccr-st-rental-commercial',
  'ccr-st-rental-passenger',
  'ccr-lt-rental-commercial',
  'ccr-lt-rental-passenger',
  'swop-commercial',
  'swop-passenger',
  'cce-checklist-van',
  'cce-checklist-passenger',
  'spare-key-undertaking',
];

function stubFlags(preopen: boolean, condition: boolean): void {
  vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', preopen ? 'true' : '');
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', condition ? 'true' : '');
}

/** Click every tile in rendered order and collect the template id each one picks. */
function renderedIds(): string[] {
  const picked: VoucherTemplate[] = [];
  render(<TemplatePicker onPick={(t) => picked.push(t)} />);
  for (const button of screen.getAllByRole('button')) fireEvent.click(button);
  return picked.map((t) => t.id);
}

describe('TemplatePicker — pre-open gate', () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])('preopen=%s condition=%s: the list is exactly today’s', (preopen, condition) => {
    stubFlags(preopen, condition);
    expect(renderedIds()).toEqual(TODAY_IDS);
    expect(screen.queryByText('Pre-Open Check')).toBeNull();
  });

  it('both public flags on: offers "Pre-Open Check" under the checklist group only', () => {
    stubFlags(true, true);
    expect(renderedIds()).toEqual([
      ...TODAY_IDS.slice(0, 8),
      'pre-open-check',
      'spare-key-undertaking',
    ]);
    const checklist = screen.getByRole('heading', { name: 'CCE Checklist' }).closest('section')!;
    expect(within(checklist).getByText('Pre-Open Check')).toBeInTheDocument();
    expect(screen.getAllByText('Pre-Open Check')).toHaveLength(1);
  });

  it('both public flags on but the schema is not ready (or unknown): the list is exactly today’s', () => {
    stubFlags(true, true);
    config.schemaReady = false;
    expect(renderedIds()).toEqual(TODAY_IDS);
    expect(screen.queryByText('Pre-Open Check')).toBeNull();
  });
});
