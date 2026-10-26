/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WALKAROUND_ANGLES } from '@/lib/damageBilling/walkaround';
import SectionCondition from './SectionCondition';
import WalkaroundCard from './WalkaroundCard';
import { gateKey, resetConditionGates, useConditionGates } from './conditionGate';
import type { ConditionsSection, PrefillSection } from './conditionApi';
import type { VoucherConditions } from './useVoucherConditions';
import { installPointerEvent, stubSvgBox, uuid } from './conditionTestUtils';

const camera = vi.hoisted(() => ({ available: true }));
vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn(async () => ({ status: 'queued' })) }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn(async () => undefined), listQueued: vi.fn(async () => []) }));
vi.mock('./readingsConfirm', async (orig) => ({ ...(await orig<object>()), saveReadingsConfirm: vi.fn(async () => undefined) }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn(async () => ({ urls: ['/uploads/w.jpg'], queued: 0, rejected: [] })) }));
vi.mock('@/lib/mobile/currentPosition', () => ({ useCapturePosition: () => ({ capture: vi.fn(async () => null), last: null, pending: false }) }));
vi.mock('@/lib/mobile/camera', () => ({ canUseInAppCamera: () => camera.available }));
vi.mock('@/lib/mobile/image', () => ({ normalizeConditionPhoto: vi.fn(async (f: File) => f) }));
vi.mock('@/components/mobile/InAppCamera', () => ({
  default: ({ onDone, onCancel }: { onDone: (f: File[]) => void; onCancel: () => void }) => (
    <div role="dialog" aria-label="Camera">
      <button type="button" onClick={() => onDone([new File(['x'], 's.jpg', { type: 'image/jpeg' })])}>Shoot</button>
      <button type="button" onClick={onCancel}>Close camera</button>
    </div>
  ),
}));

beforeAll(() => {
  installPointerEvent();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  stubSvgBox();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
beforeEach(() => {
  resetConditionGates();
  camera.available = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const section = (role: 'CHECK_IN' | 'CHECK_OUT', key: string, photos: NonNullable<ConditionsSection['condition']>['photos'] = []): ConditionsSection => ({
  sectionKey: key, role, locked: false, baseline: null,
  condition: {
    id: uuid(1), diagramType: 'CAR', vehicleNumber: 'SNB4821K', odometerKm: 41500, energy: 'FUEL', fuelEighths: 4, batteryPct: null,
    remarks: '', capturedAt: null, lockedAt: null, marks: [], photos,
  },
});
const prefill = (role: 'CHECK_IN' | 'CHECK_OUT', key: string): PrefillSection => ({
  sectionKey: key, role, vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K', vehicleModel: null, diagramType: 'CAR', readings: null,
});
const data = (s: ConditionsSection): VoucherConditions => ({
  enabled: true, loading: false, error: false,
  conditions: new Map([[s.sectionKey, s]]), prefill: new Map([[s.sectionKey, prefill(s.role as 'CHECK_IN', s.sectionKey)]]),
  drafts: new Map(), confirms: new Map([[s.sectionKey, { confirmedAt: 'x', readings: { odometerKm: 41500, energy: 'FUEL', fuelEighths: 4, batteryPct: null } }]]),
});

function GateProbe({ sectionKey }: { sectionKey: string }) {
  const g = useConditionGates().get(gateKey('7', sectionKey));
  return <output data-testid="gate">{g ? `${g.ready}|${g.reason ?? ''}|${g.progress.filled}/${g.progress.total}` : 'none'}</output>;
}

function renderLeg(s: ConditionsSection, extra: Partial<VoucherConditions> = {}) {
  render(
    <>
      <SectionCondition voucherId="7" sectionKey={s.sectionKey} spec={{ role: s.role, vehicle: 'PRIMARY', ...(s.sectionKey === 'close' ? { baselineFrom: 'open' } : {}) }} data={{ ...data(s), ...extra }} readOnly={false} />
      <GateProbe sectionKey={s.sectionKey} />
    </>,
  );
}

const allEight = WALKAROUND_ANGLES.map((a, i) => ({ id: uuid(100 + i), markId: null, kind: 'WALKAROUND', angle: a.code, url: `/uploads/${a.code}.jpg` }));

describe('walk-around photos in a condition leg (damage billing)', () => {
  it('flag off: no card, and the check-in gate is unchanged (readings + marks only)', () => {
    renderLeg(section('CHECK_IN', 'close'));
    expect(screen.queryByRole('region', { name: 'Walk-around photos' })).not.toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|\|2\/2$/);
  });

  it('check-in: eight labelled tiles, "0 of 8", and signing waits naming what is missing', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    renderLeg(section('CHECK_IN', 'close'));
    const card = screen.getByRole('region', { name: 'Walk-around photos' });
    expect(within(card).getByText('0 of 8')).toBeInTheDocument();
    expect(within(card).getByText(/Required before this leg is signed/)).toBeInTheDocument();
    expect(within(card).getAllByRole('button', { name: /: take photo$/ })).toHaveLength(8);
    expect(within(card).getByRole('button', { name: 'Fuel / EV gauge: take photo' })).toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent('false|Take the walk-around photos before signing — Front, Rear');
    expect(screen.getByTestId('gate')).toHaveTextContent('2/3');
  });

  it('check-in with the full set from the server: ready, "8 of 8", tiles offer a retake', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    renderLeg(section('CHECK_IN', 'close', allEight));
    expect(screen.getByText('8 of 8')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Front: photo taken, retake' })).toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|\|3\/3$/);
  });

  it('shots still queued from an earlier visit count as taken ("on phone")', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    const queued = [{ conditionId: uuid(1), angle: 'REAR' as const, clientPhotoId: 'q1', failed: false }];
    renderLeg(section('CHECK_IN', 'close'), { walkaroundQueued: new Map([[uuid(1), queued]]) });
    expect(screen.getByRole('button', { name: 'Rear: photo on phone, retake' })).toBeInTheDocument();
    expect(screen.getByText('1 of 8')).toBeInTheDocument();
  });

  it('SWOP hand-back (check-in with no same-voucher check-out): offered as optional, never blocks signing', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    renderLeg(section('CHECK_IN', 'customer-vehicle'));
    expect(screen.getByText(/Optional/)).toBeInTheDocument();
    expect(screen.getByTestId('gate')).not.toHaveTextContent(/walk-around/i);
  });

  it('check-out: offered as optional and never blocks signing', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    renderLeg(section('CHECK_OUT', 'open'));
    expect(screen.getByText(/Optional/)).toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|\|2\/2$/);
  });

  it('a tile opens the live camera; the shot fills the tile and the count moves', async () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    renderLeg(section('CHECK_IN', 'close'));
    fireEvent.click(screen.getByRole('button', { name: 'Rear: take photo' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Shoot' })));
    expect(screen.queryByRole('dialog', { name: 'Camera' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Rear: photo taken, retake' })).toBeInTheDocument();
    expect(screen.getByText('1 of 8')).toBeInTheDocument();
  });
});

describe('WalkaroundCard', () => {
  const props = { shots: {}, missing: WALKAROUND_ANGLES.map((a) => a.code), required: true, onCapture: vi.fn(async () => undefined) };

  it('without the in-app camera, a tile opens the phone camera intent (capture, never the gallery)', () => {
    camera.available = false;
    const { container } = render(<WalkaroundCard {...props} readOnly={false} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toHaveAttribute('capture', 'environment');
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Front: take photo' }));
    expect(click).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /phone camera/ })).not.toBeInTheDocument();
  });

  it('read-only (signed leg): tiles are disabled and no camera fallback is offered', () => {
    render(<WalkaroundCard {...props} readOnly />);
    expect(screen.getByRole('button', { name: 'Front: no photo' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /phone camera/ })).not.toBeInTheDocument();
  });
});
