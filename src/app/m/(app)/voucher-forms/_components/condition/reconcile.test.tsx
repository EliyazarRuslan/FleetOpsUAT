/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveConditionOrQueue } from '@/lib/offline/vehicleCondition';
import SectionCondition from './SectionCondition';
import { reconcileMarks } from './reconcile';
import { AUTOSAVE_DEBOUNCE_MS } from './useConditionAutosave';
import { resetConditionGates } from './conditionGate';
import type { ApiCondition, ConditionsSection } from './conditionApi';
import type { VoucherConditions } from './useVoucherConditions';
import { installPointerEvent, mark, stubSvgBox, uuid } from './conditionTestUtils';

vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn(async () => ({ status: 'queued' })) }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn() }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));
vi.mock('./readingsConfirm', async (orig) => ({ ...(await orig<object>()), saveReadingsConfirm: vi.fn(async () => undefined) }));
vi.mock('@/lib/mobile/currentPosition', () => ({ useCapturePosition: () => ({ capture: async () => ({ status: 'DENIED' }), last: null, pending: false }) }));

const save = vi.mocked(saveConditionOrQueue);
let n = 500;
const newId = () => uuid(n++);

beforeAll(() => {
  installPointerEvent();
  stubSvgBox();
});
beforeEach(() => {
  resetConditionGates();
  save.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Check-out mark B1 carried by the server into the check-in as C1 (its own id).
const B1 = mark(1, { status: 'NEW' });
const C1 = mark(11, { status: 'PRE_EXISTING', baselineMarkId: uuid(1) });

describe('reconcileMarks', () => {
  it('adds a carried server mark the phone lacks; leaves local NEW marks alone', () => {
    const local = [mark(2, { x: 0.7 })];
    const out = reconcileMarks(local, [C1], [], newId);
    expect(out.map((m) => m.id)).toEqual([uuid(2), uuid(11)]);
    expect(out[1]).toMatchObject({ fromBaseline: true, status: 'PRE_EXISTING', baselineMarkId: uuid(1) });
  });

  it('adopts the server id for a local copy of the same baseline mark, keeping the local status', () => {
    const local = [mark(3, { status: 'RESOLVED', baselineMarkId: uuid(1), fromBaseline: true })];
    expect(reconcileMarks(local, [C1], [], newId)).toEqual([expect.objectContaining({ id: uuid(11), status: 'RESOLVED' })]);
  });

  it('keeps a local Repaired on the same id; returns the same array when nothing changes', () => {
    const local = [mark(11, { status: 'RESOLVED', baselineMarkId: uuid(1), fromBaseline: true })];
    expect(reconcileMarks(local, [C1], [], newId)).toBe(local);
  });

  it('baseline known: drops a carried mark citing a mark of another record; keeps NEW marks and valid carries', () => {
    const stale = mark(5, { status: 'PRE_EXISTING', baselineMarkId: uuid(40), fromBaseline: true });
    const mine = mark(6, { x: 0.7 });
    const local = [stale, mine, mark(11, { status: 'PRE_EXISTING', baselineMarkId: uuid(1), fromBaseline: true })];
    const out = reconcileMarks(local, [C1], [B1], newId, { pruneStale: true });
    expect(out.map((m) => m.id)).toEqual([uuid(6), uuid(11)]);
    // Without the flag (a save's echo, or no GET yet) nothing is dropped.
    expect(reconcileMarks(local, [C1], [B1], newId).map((m) => m.id)).toContain(uuid(5));
    // No baseline at all and nothing carried: every carried mark is stale.
    expect(reconcileMarks([stale, mine], [], [], newId, { pruneStale: true }).map((m) => m.id)).toEqual([uuid(6)]);
  });

  it('seeds uncited baseline marks as Already there', () => {
    const out = reconcileMarks([], [], [B1, mark(4, { status: 'RESOLVED' })], newId);
    expect(out).toEqual([expect.objectContaining({ status: 'PRE_EXISTING', baselineMarkId: uuid(1), fromBaseline: true })]);
  });
});

const baseline = { id: uuid(70), role: 'CHECK_OUT' as const, diagramType: 'CAR' as const, odometerKm: 41200, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null, lockedAt: 'x', marks: [B1] };
const server = (marks: ApiCondition['marks']): ApiCondition => ({
  id: uuid(90), diagramType: 'CAR', vehicleNumber: 'SNB4821K', odometerKm: 41500, energy: 'FUEL', fuelEighths: 4, batteryPct: null,
  remarks: '', capturedAt: null, lockedAt: null, marks,
});
const section = (condition: ApiCondition | null): ConditionsSection => ({ sectionKey: 'close', role: 'CHECK_IN', locked: false, condition, baseline });
const data = (over: Partial<VoucherConditions>): VoucherConditions => ({
  enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), ...over,
});
const staleDraft = (marks: ApiCondition['marks']) => ({
  payload: { id: uuid(90), odometerKm: 41500, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, remarks: '', gps: { status: 'DENIED' as const }, capturedAt: 't', marks },
  savedAt: 1,
});

const renderClose = (d: VoucherConditions) =>
  render(<SectionCondition voucherId="7" sectionKey="close" spec={{ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' }} data={d} readOnly={false} />);

async function editOdometer(value: string) {
  fireEvent.change(screen.getByLabelText('Odometer'), { target: { value } });
  await act(async () => {
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
  });
}

const sentMarks = () => (save.mock.calls.at(-1)?.[2] as { marks: { id: string; status: string }[] }).marks;

describe('check-in card and server-carried marks', () => {
  it('a stale phone draft (saved before the carry) still sends the carried marks', async () => {
    renderClose(data({ conditions: new Map([['close', section(server([C1]))]]), drafts: new Map([['close', staleDraft([])]]) }));
    await editOdometer('41510');
    expect(sentMarks()).toEqual([expect.objectContaining({ id: uuid(11), status: 'PRE_EXISTING', baselineMarkId: uuid(1) })]);
  });

  it('marks carried from an older voucher before this one’s check-out was signed are dropped, so the save is accepted (VF-000035)', async () => {
    const older = { ...mark(41, { status: 'PRE_EXISTING' }), baselineMarkId: uuid(40) };
    renderClose(data({ conditions: new Map([['close', section(null)]]), drafts: new Map([['close', staleDraft([older])]]) }));
    await editOdometer('41510');
    expect(sentMarks()).toEqual([expect.objectContaining({ status: 'PRE_EXISTING', baselineMarkId: uuid(1) })]);
  });

  it('offline (no GET): a draft’s carried marks are kept as they are', async () => {
    const older = { ...mark(41, { status: 'PRE_EXISTING' }), baselineMarkId: uuid(40) };
    renderClose(data({ error: true, drafts: new Map([['close', staleDraft([older])]]) }));
    fireEvent.click(screen.getByRole('button', { name: 'Add mark on Top view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save mark' }));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(sentMarks().map((m) => m.id)).toContain(uuid(41));
  });

  it('a Repaired tick on the phone survives the reconcile', async () => {
    const repaired = { ...C1, status: 'RESOLVED' as const };
    renderClose(data({ conditions: new Map([['close', section(server([C1]))]]), drafts: new Map([['close', staleDraft([repaired])]]) }));
    await editOdometer('41510');
    expect(sentMarks()).toEqual([expect.objectContaining({ id: uuid(11), status: 'RESOLVED' })]);
  });

  it('adopts the server copy returned by a live save', async () => {
    save.mockResolvedValueOnce({ status: 'saved', data: { condition: server([C1]), compare: {} as never } });
    renderClose(data({ conditions: new Map([['close', { ...section(null), baseline: null }]]) }));
    await editOdometer('41510');
    expect(screen.getByRole('button', { name: /^1 · .* · Already there/ })).toBeInTheDocument();
    await editOdometer('41520');
    expect(sentMarks()).toEqual([expect.objectContaining({ id: uuid(11) })]);
  });

  it('a GPS fix alone never sends a save', async () => {
    renderClose(data({ conditions: new Map([['close', section(server([C1]))]]) }));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('offline first open (no GET): says so, and never saves an empty set over the server', async () => {
    renderClose(data({ error: true }));
    expect(screen.getByText(/Check-out damage couldn’t load/)).toBeInTheDocument();
    await editOdometer('41510');
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add mark on Top view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save mark' }));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(sentMarks()).toEqual([expect.objectContaining({ status: 'NEW' })]);
  });
});
