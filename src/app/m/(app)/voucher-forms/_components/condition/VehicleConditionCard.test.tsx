/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WALKAROUND_ANGLES } from '@/lib/damageBilling/walkaround';
import { MobileApiError } from '@/lib/mobile/client';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { saveConditionOrQueue } from '@/lib/offline/vehicleCondition';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import SectionCondition from './SectionCondition';
import VoucherSignatures from '../VoucherSignatures';
import { templateSignatureSlots } from '../formHelpers';
import { gateKey, resetConditionGates, runBeforeSign, useConditionGates } from './conditionGate';
import type { ConditionsSection, PrefillSection } from './conditionApi';
import type { VoucherConditions } from './useVoucherConditions';
import { installPointerEvent, mark, stubSvgBox, uuid } from './conditionTestUtils';

vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn(async () => ({ status: 'queued' })) }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn() }));
const saveConfirm = vi.fn<(...a: unknown[]) => Promise<void>>(async () => undefined);
vi.mock('./readingsConfirm', async (orig) => ({ ...(await orig<object>()), saveReadingsConfirm: (...a: unknown[]) => saveConfirm(...a) }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));
const capture = vi.fn(async () => ({ status: 'OK' as const, lat: 1.3521, lng: 103.8198, accuracyM: 12 }));
vi.mock('@/lib/mobile/currentPosition', () => ({ useCapturePosition: () => ({ capture, last: null, pending: false }) }));
vi.mock('@/lib/mobile/camera', () => ({ canUseInAppCamera: () => true }));
vi.mock('@/lib/mobile/image', () => ({ normalizeConditionPhoto: vi.fn(async (f: File) => f) }));
vi.mock('@/components/mobile/InAppCamera', () => ({
  default: ({ onDone }: { onDone: (f: File[]) => void }) => (
    <div role="dialog" aria-label="Camera">
      <button type="button" onClick={() => onDone([new File(['x'], 's.jpg', { type: 'image/jpeg' })])}>Shoot</button>
    </div>
  ),
}));

beforeAll(() => {
  installPointerEvent();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  stubSvgBox();
});
beforeEach(() => resetConditionGates());
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const prefill: PrefillSection = {
  sectionKey: 'close', role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K', vehicleModel: 'Toyota Altis', diagramType: 'CAR',
  readings: { checkpoint: 'RETURN', odometer: 41512, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt: '2026-10-21T06:30:00Z' },
};
const conditions: ConditionsSection = {
  sectionKey: 'close', role: 'CHECK_IN', locked: false, condition: null,
  baseline: { id: uuid(70), role: 'CHECK_OUT', diagramType: 'CAR', odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, lockedAt: 'x', marks: [mark(71)] },
};
const data = (over: Partial<VoucherConditions> = {}): VoucherConditions => ({
  enabled: true, loading: false, error: false,
  conditions: new Map([['close', conditions]]), prefill: new Map([['close', prefill]]), drafts: new Map(), confirms: new Map(), ...over,
});

function GateProbe() {
  const g = useConditionGates().get(gateKey('7', 'close'));
  return <output data-testid="gate">{g ? `${g.ready}|${g.reason ?? ''}` : 'none'}</output>;
}

function renderClose(readOnly = false, d = data()) {
  render(
    <>
      <SectionCondition voucherId="7" sectionKey="close" spec={{ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' }} data={d} readOnly={readOnly} />
      <GateProbe />
    </>,
  );
}

describe('vehicle condition in a voucher section', () => {
  it('CHECK_IN: plate, baseline mark already there, prefill readings and the comparison', () => {
    renderClose();
    expect(screen.getByText('SNB4821K')).toBeInTheDocument();
    expect(screen.getByText('From the return reading 14:30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^1 · Front door \(L\) · Dent · Minor · Already there/ })).toBeInTheDocument();
    expect(screen.getByText('312 km')).toBeInTheDocument();
    expect(screen.getByText('−2/8')).toBeInTheDocument();
    expect(capture).toHaveBeenCalled();
  });

  it('gates signing until readings are confirmed', () => {
    renderClose();
    expect(screen.getByTestId('gate')).toHaveTextContent('false|Confirm the vehicle readings before signing.');
    fireEvent.click(screen.getByRole('switch', { name: /Confirm readings/ }));
    expect(screen.getByTestId('gate')).toHaveTextContent('true|');
  });

  it('pre-open flag alone leaves the rental close leg as before: no walk-around card, no walk-around hold', () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const readings = { odometerKm: 41512, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null };
    renderClose(false, data({ confirms: new Map([['close', { confirmedAt: 't', readings }]]) }));
    expect(screen.queryByRole('region', { name: 'Walk-around photos' })).not.toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|$/);
  });

  it('damage billing on: the rental close leg still requires the walk-around set', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    const readings = { odometerKm: 41512, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null };
    renderClose(false, data({ confirms: new Map([['close', { confirmedAt: 't', readings }]]) }));
    expect(screen.getByRole('region', { name: 'Walk-around photos' })).toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^false\|Take the walk-around photos before signing/);
  });

  it('a confirmation kept on the phone survives a reload — only for the same readings', () => {
    const readings = { odometerKm: 41512, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null };
    renderClose(false, data({ confirms: new Map([['close', { confirmedAt: 't', readings }]]) }));
    expect(screen.getByRole('switch', { name: /Confirm readings/ })).toBeChecked();
    expect(screen.getByTestId('gate')).toHaveTextContent('true|');
    fireEvent.change(screen.getByLabelText('Odometer'), { target: { value: '41600' } });
    expect(screen.getByRole('switch', { name: /Confirm readings/ })).not.toBeChecked();
    expect(saveConfirm).toHaveBeenLastCalledWith('7', 'close', null);
    cleanup();
    renderClose(false, data({ confirms: new Map([['close', { confirmedAt: 't', readings: { ...readings, odometerKm: 1 } }]]) }));
    expect(screen.getByRole('switch', { name: /Confirm readings/ })).not.toBeChecked();
  });

  it('confirming stores the confirmed readings', () => {
    renderClose();
    fireEvent.click(screen.getByRole('switch', { name: /Confirm readings/ }));
    expect(saveConfirm).toHaveBeenLastCalledWith('7', 'close', expect.objectContaining({ odometerKm: 41512, fuelEighths: 4 }));
  });

  it('before a signature: fresh GPS, then the save is flushed with it', async () => {
    renderClose();
    fireEvent.change(screen.getByLabelText('Odometer'), { target: { value: '41520' } });
    await act(() => runBeforeSign(gateKey('7', 'close')));
    expect(saveConditionOrQueue).toHaveBeenLastCalledWith('7', 'close', expect.objectContaining({
      odometerKm: 41520,
      gps: { status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: 12 },
      marks: [expect.objectContaining({ status: 'PRE_EXISTING', baselineMarkId: uuid(71) })],
    }), { beforeSign: true });
  });

  it('before a signature: a condition save the server refuses stops the signature, with the reason', async () => {
    renderClose();
    vi.mocked(saveConditionOrQueue).mockRejectedValueOnce(new MobileApiError('No vehicle is known for this section', 422, 'NO_VEHICLE'));
    await expect(runBeforeSign(gateKey('7', 'close'))).rejects.toThrow(
      'Not signed yet — the vehicle condition for this stage could not be saved: No vehicle is known for this section',
    );
    // Once the save goes through, the same press signs.
    await act(() => runBeforeSign(gateKey('7', 'close')));
  });

  it('locked: read-only, no gate, no confirm toggle', () => {
    renderClose(true);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByTestId('gate')).toHaveTextContent('none');
  });

  describe('EV surcharge notice stays in step with the bill (needs a check-out baseline)', () => {
    const evPrefill: PrefillSection = {
      ...prefill,
      readings: { checkpoint: 'RETURN', odometer: 41512, energy: 'EV', fuelEighths: null, batteryPct: 60, capturedAt: '2026-10-21T06:30:00Z' },
    };
    const evData = (baseline: ConditionsSection['baseline']) =>
      data({ conditions: new Map([['close', { ...conditions, baseline }]]), prefill: new Map([['close', evPrefill]]) });

    it('no check-out baseline → no comparison and no EV notice (the bill has no EV lines either)', () => {
      renderClose(false, evData(null));
      expect(screen.queryByRole('region', { name: 'Since check-out' })).toBeNull();
      expect(screen.queryByText(/surcharge plus top-up applies/)).toBeNull();
    });

    it('baseline present with an unknown battery → the 80% notice shows (the bill charges)', () => {
      renderClose(false, evData({ ...conditions.baseline!, energy: 'EV', fuelEighths: null, batteryPct: null }));
      expect(screen.getByText('Battery below 80%. $25 + GST surcharge plus top-up applies.')).toBeInTheDocument();
    });
  });

  it('nothing from the server still opens for manual entry', () => {
    renderClose(false, data({ conditions: new Map(), prefill: new Map() }));
    expect(screen.getByText('Enter now')).toBeInTheDocument();
    expect(screen.getByText(/No damage marked yet/)).toBeInTheDocument();
  });
});

describe('VoucherSignatures gate', () => {
  // Today's forms carry one slot per stage; a second slot in the same stage pins "the note shows once per stage".
  const [openSlot] = templateSignatureSlots(getVoucherTemplate('rental-st-passenger')).filter((s) => s.sectionKey === 'open');
  const slots = [openSlot, { ...openSlot, slot: { key: 'open-staff', label: 'Checked by', signer: 'STAFF' as const } }];

  it('blocks the section\'s slots with the reason and a Show link', () => {
    const onConfirm = vi.fn();
    const gate = { ready: false, reason: 'Major damage needs a photo — mark 2.', markId: uuid(2), progress: { filled: 1, total: 2 } };
    render(
      <VoucherSignatures slots={slots} signatureBySlot={new Map()} pendingSlots={new Set()} staffName="Ahmad" disabled={false} gateFor={() => gate} onConfirm={onConfirm} />,
    );
    expect(screen.getAllByText('Major damage needs a photo — mark 2.')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Show' })).toBeInTheDocument();
    expect(slots.length).toBeGreaterThan(1);
  });

  it('a ready gate leaves the slots alone', () => {
    const ready = { ready: true, reason: null, markId: null, progress: { filled: 2, total: 2 } };
    render(
      <VoucherSignatures slots={slots} signatureBySlot={new Map()} pendingSlots={new Set()} staffName="" disabled={false} gateFor={() => ready} onConfirm={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull();
  });
});

describe('pre-open bodywork CHECKLIST: required walk-around', () => {
  const PREOPEN_SPEC: SectionConditionSpec = { role: 'CHECKLIST', vehicle: 'PRIMARY', walkaround: 'REQUIRED' };
  const CCE_SPEC: SectionConditionSpec = { role: 'CHECKLIST', vehicle: 'PRIMARY' };
  const readings = { odometerKm: 41500, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null };
  const sevenShots = WALKAROUND_ANGLES.slice(0, 7).map((a, i) => ({ id: uuid(100 + i), markId: null, kind: 'WALKAROUND', angle: a.code, url: `/uploads/${a.code}.jpg` }));
  const checklist = (photos: NonNullable<ConditionsSection['condition']>['photos'] = []): VoucherConditions => ({
    enabled: true, loading: false, error: false,
    conditions: new Map([['bodywork', {
      sectionKey: 'bodywork', role: 'CHECKLIST', locked: false, baseline: null,
      condition: {
        id: uuid(1), diagramType: 'CAR', vehicleNumber: 'SNB4821K', ...readings,
        remarks: '', capturedAt: null, lockedAt: null, marks: [], photos,
      },
    }]]),
    prefill: new Map([['bodywork', { sectionKey: 'bodywork', role: 'CHECKLIST', vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K', vehicleModel: null, diagramType: 'CAR', readings: null }]]),
    drafts: new Map(),
    confirms: new Map([['bodywork', { confirmedAt: 'x', readings }]]),
  });

  function BodyworkGate() {
    const g = useConditionGates().get(gateKey('7', 'bodywork'));
    return <output data-testid="gate">{g ? `${g.ready}|${g.reason ?? ''}` : 'none'}</output>;
  }
  function renderBodywork(spec: SectionConditionSpec, d = checklist()) {
    render(
      <>
        <SectionCondition voucherId="7" sectionKey="bodywork" spec={spec} data={d} readOnly={false} />
        <BodyworkGate />
      </>,
    );
  }

  it('pre-open flag only: the walk-around card is shown as required and signing waits for all eight', () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    renderBodywork(PREOPEN_SPEC);
    const card = screen.getByRole('region', { name: 'Walk-around photos' });
    expect(card).toHaveTextContent('0 of 8');
    expect(card).toHaveTextContent(/Required before this leg is signed/);
    expect(screen.getByTestId('gate')).toHaveTextContent(
      /^false\|Take the walk-around photos before signing — Front, Rear, .*Boot \/ cargo still needed\.$/,
    );
  });

  it('still gated while the last shot is uploading', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    vi.mocked(uploadOrQueuePhotosDetailed).mockImplementationOnce(() => new Promise(() => undefined));
    renderBodywork(PREOPEN_SPEC, checklist(sevenShots));
    expect(screen.getByTestId('gate')).toHaveTextContent('false|Take the walk-around photos before signing — Boot / cargo still needed.');
    fireEvent.click(screen.getByRole('button', { name: 'Boot / cargo: take photo' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Shoot' })));
    expect(screen.getByTestId('gate')).toHaveTextContent('false|Walk-around photos still uploading — Boot / cargo.');
  });

  it('the CCE checklist (bare CHECKLIST) shows no walk-around card, even with the pre-open flag on', () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    renderBodywork(CCE_SPEC);
    expect(screen.queryByRole('region', { name: 'Walk-around photos' })).not.toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|$/);
  });

  it('all flags off: no walk-around card and no walk-around gate, even on the pre-open spec', () => {
    renderBodywork(PREOPEN_SPEC);
    expect(screen.queryByRole('region', { name: 'Walk-around photos' })).not.toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent(/^true\|$/);
  });
});
