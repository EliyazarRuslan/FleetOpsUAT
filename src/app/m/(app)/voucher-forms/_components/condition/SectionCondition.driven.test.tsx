/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import SectionCondition from './SectionCondition';
import { resetConditionGates } from './conditionGate';
import type { ConditionsSection } from './conditionApi';
import type { VoucherConditions } from './useVoucherConditions';
import { installPointerEvent, stubSvgBox, uuid } from './conditionTestUtils';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';

vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn(async () => ({ status: 'queued' })) }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn() }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));
vi.mock('./readingsConfirm', async (orig) => ({ ...(await orig<object>()), saveReadingsConfirm: vi.fn(async () => undefined) }));
vi.mock('@/lib/mobile/currentPosition', () => ({ useCapturePosition: () => ({ capture: async () => ({ status: 'DENIED' }), last: null, pending: false }) }));

beforeAll(() => { installPointerEvent(); stubSvgBox(); });
beforeEach(() => resetConditionGates());
afterEach(cleanup);

const LINE = /Driven during service/;
const savedSection = (key: string, role: ConditionsSection['role'], km: number, locked = false): ConditionsSection => ({
  sectionKey: key, role, locked, baseline: null,
  condition: { id: uuid(key.length + km), diagramType: 'CAR', vehicleNumber: 'SNB1A', odometerKm: km, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: '', capturedAt: null, lockedAt: null, marks: [] },
});
const draftOf = (km: number) => ({
  payload: { id: uuid(900), odometerKm: km, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, remarks: '', gps: { status: 'DENIED' as const }, capturedAt: 't', marks: [] },
  savedAt: 1,
});
const data = (over: Partial<VoucherConditions>): VoucherConditions => ({
  enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), ...over,
});
const CUST_OUT: SectionConditionSpec = { role: 'CHECK_OUT', vehicle: 'PRIMARY' };

describe('Driven during service on exchange cust-out', () => {
  it('cust-in as a phone draft, cust-out saved and read-only (locked): the line uses both', () => {
    render(<SectionCondition voucherId="7" sectionKey="cust-out" spec={CUST_OUT} readOnly
      data={data({ drafts: new Map([['cust-in', draftOf(10000)]]), conditions: new Map([['cust-out', savedSection('cust-out', 'CHECK_OUT', 10250, true)]]) })} />);
    expect(screen.getByText('Driven during service: 250 km')).toBeInTheDocument();
  });

  it('draft cust-in beats the saved cust-in', () => {
    render(<SectionCondition voucherId="7" sectionKey="cust-out" spec={CUST_OUT} readOnly={false}
      data={data({ drafts: new Map([['cust-in', draftOf(10000)]]),
        conditions: new Map([['cust-in', savedSection('cust-in', 'CHECK_IN', 9000)], ['cust-out', savedSection('cust-out', 'CHECK_OUT', 10100)]]) })} />);
    expect(screen.getByText('Driven during service: 100 km')).toBeInTheDocument();
  });

  it.each([
    ['cust-in', { role: 'CHECK_IN', vehicle: 'PRIMARY' }],
    ['repl-out', { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' }],
    ['repl-in', { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' }],
    ['open', { role: 'CHECK_OUT', vehicle: 'PRIMARY' }],
    ['close', { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' }],
  ] as const)('not shown on %s', (key, spec) => {
    render(<SectionCondition voucherId="7" sectionKey={key} spec={spec} readOnly
      data={data({ drafts: new Map([['cust-in', draftOf(10000)]]), conditions: new Map([[key, savedSection(key, spec.role, 10500)]]) })} />);
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });
});
