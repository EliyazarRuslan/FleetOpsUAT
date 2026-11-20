/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiMark, ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { JobVoucherState } from '../../_lib/useJobVoucher';

const m = vi.hoisted(() => ({
  enabled: true,
  initial: { kind: 'none' } as { kind: string; voucher?: unknown },
  startImpl: vi.fn(),
  conditions: new Map<string, unknown>(),
  refresh: vi.fn(),
  push: vi.fn(),
  prefill: new Map<string, unknown>(),
  drafts: new Map<string, unknown>(),
  save: vi.fn(),
  loadDraft: vi.fn(),
  saveConfirm: vi.fn(),
}));

// "No new damage" reads the stage fresh from the server, then saves through the offline queue.
vi.mock('@/lib/mobile/client', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/mobile/client')>()),
  mobileApi: {
    get: vi.fn(async (url: string) => ({
      sections: [...(url.endsWith('/prefill') ? m.prefill : m.conditions).values()],
    })),
  },
}));
// The id SectionCondition mints once per voucher section (localStorage-backed in the app).
vi.mock('@/lib/offline/clientId', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/offline/clientId')>()),
  getStableClientId: (scope: string) => `minted:${scope}`,
}));
vi.mock('@/lib/offline/vehicleCondition', () => ({
  saveConditionOrQueue: m.save,
  loadConditionDraft: m.loadDraft,
}));
vi.mock('@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm', () => ({
  saveReadingsConfirm: m.saveConfirm,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }));

vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabled: () => m.enabled }));

// A small stand-in for the real hook: same contract (state, start, startError),
// no network. A resolved start makes the voucher ready, a rejected one keeps its reason.
vi.mock('../../_lib/useJobVoucher', async () => {
  const { useState } = await import('react');
  return {
    jobVoucherQueryKey: (jobId: string) => ['mobile-job-voucher', jobId],
    useJobVoucher: () => {
      const [state, setState] = useState(m.enabled ? m.initial : { kind: 'off' });
      const [startError, setStartError] = useState('');
      const start = async (voucherType: string) => {
        setStartError('');
        try {
          const voucher = await m.startImpl(voucherType);
          setState({ kind: 'ready', voucher });
          return voucher;
        } catch (err) {
          setStartError((err as Error).message);
          throw err;
        }
      };
      return { state, start, starting: false, startError };
    },
  };
});

vi.mock('@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions', () => ({
  prefillQueryKey: (voucherId: string) => ['mobile-voucher-prefill', voucherId],
  useVoucherConditions: (voucherId: string) => ({
    enabled: voucherId !== '',
    loading: false,
    error: false,
    conditions: voucherId === '' ? new Map() : m.conditions,
    prefill: voucherId === '' ? new Map() : m.prefill,
    drafts: voucherId === '' ? new Map() : m.drafts,
    confirms: new Map(),
    refresh: m.refresh,
  }),
}));

vi.mock('@/app/m/(app)/voucher-forms/_components/condition/SectionCondition', () => ({
  default: (p: { voucherId: string; sectionKey: string; readOnly: boolean }) => (
    <div data-testid="section-condition" data-voucher={p.voucherId} data-section={p.sectionKey} data-readonly={String(p.readOnly)} />
  ),
}));

import JobConditionBlock from './JobConditionBlock';
import VehicleSection from '../VehicleSection';
import { EMPTY_FORM } from '../../_lib/formDefaults';

const EXCHANGE: JobVoucherRef = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'DRAFT' };

const card = (over: Partial<DetailingCard> = {}): DetailingCard =>
  ({
    id: '77', vehicleNumber: 'SNB1234A', vehicleType: 'Sedan', replacementVehicle: null, replacementDecision: null,
    status: 'IN_PROGRESS', isOpenRental: false, workshopPairs: [], ...over,
  }) as unknown as DetailingCard;

const mark = (id: string, status: ApiMark['status']): ApiMark => ({
  id, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'DENT', severity: 'MINOR', note: '', status,
});

function signedSection(sectionKey: string, marks: ApiMark[]): ConditionsSection {
  return {
    sectionKey, role: 'CHECK_IN', locked: true, baseline: null,
    condition: {
      id: 'c1', diagramType: 'CAR', vehicleNumber: 'SNB1234A', odometerKm: 1000, energy: 'FUEL', fuelEighths: 4,
      batteryPct: null, remarks: '', capturedAt: null, lockedAt: '2026-11-20T10:00:00', marks,
    },
  };
}

let qc: QueryClient;
function wrap(ui: ReactNode) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
const block = (c: DetailingCard = card(), viewerOnly = false, onBeforeLeave?: () => Promise<boolean>) =>
  wrap(<JobConditionBlock card={c} ccrName="Tan Ah Kow" viewerOnly={viewerOnly} onBeforeLeave={onBeforeLeave} />);

const chips = () => within(screen.getByRole('group', { name: 'Stage' })).getAllByRole('button');
const pressed = () => chips().find((b) => b.getAttribute('aria-pressed') === 'true');
const sheetCondition = async () => within(await screen.findByRole('dialog')).getByTestId('section-condition');

beforeEach(() => {
  m.enabled = true;
  m.initial = { kind: 'none' } satisfies JobVoucherState;
  m.conditions = new Map();
  m.prefill = new Map();
  m.drafts = new Map();
  m.startImpl.mockResolvedValue(EXCHANGE);
  m.loadDraft.mockResolvedValue(null);
  m.saveConfirm.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('JobConditionBlock', () => {
  it('renders nothing with the flag off', () => {
    m.enabled = false;
    const { container } = block();
    expect(container.textContent).toBe('');
  });

  it('renders nothing when the caller is not on the job (voucher GET 404)', () => {
    // The hook reads that 404 as `off` (see useJobVoucher.test); the flag itself is on.
    m.initial = { kind: 'off' };
    const { container } = block();
    expect(container.textContent).toBe('');
  });

  it('shows one quiet line while the voucher is loading', () => {
    m.initial = { kind: 'loading' };
    block();
    expect(screen.getByRole('status').textContent).toBe('Checking vehicle condition…');
  });

  it('a job without a replacement shows two stage chips, with one four', () => {
    block();
    expect(screen.getByRole('heading', { name: 'Vehicle condition' })).toBeTruthy();
    expect(chips().map((b) => b.textContent)).toEqual(['Customer car · InNot recorded', 'Customer car · OutNot recorded']);
    cleanup();
    block(card({ replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED' }));
    expect(chips()).toHaveLength(4);
  });

  it('the stage for now is selected — collection before return, return at READY_RETURN', () => {
    block();
    expect(pressed()?.textContent).toContain('Customer car · In');
    cleanup();
    block(card({ status: 'READY_RETURN' }));
    expect(pressed()?.textContent).toContain('Customer car · Out');
  });

  it('a tapped chip becomes the selected stage', () => {
    block();
    fireEvent.click(chips()[1]);
    expect(pressed()?.textContent).toContain('Customer car · Out');
  });

  it('Mark damage with no voucher starts one and opens the sheet', async () => {
    block();
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    const sheet = await sheetCondition();
    expect(m.startImpl).toHaveBeenCalledWith('exchange-passenger');
    expect(sheet.dataset.voucher).toBe('5');
    expect(sheet.dataset.section).toBe('cust-in');
    expect(sheet.dataset.readonly).toBe('false');
    expect(within(screen.getByRole('dialog')).getByText('SNB1234A')).toBeTruthy();
  });

  it('a failed start shows the reason and Try again, and no sheet', async () => {
    m.startImpl.mockRejectedValueOnce(new Error('Someone else is starting this just now. Try again.'));
    block();
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Someone else is starting this just now. Try again.');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await sheetCondition();
    expect(m.startImpl).toHaveBeenCalledTimes(2);
    expect(m.startImpl).toHaveBeenLastCalledWith('exchange-passenger');
  });

  it('a rental job asks short or long term first', async () => {
    m.startImpl.mockResolvedValue({ ...EXCHANGE, voucherType: 'rental-lt-passenger' });
    block(card({ isOpenRental: true }));
    expect(chips().map((b) => b.textContent)).toEqual(['Open rentalNot recorded', 'Close rentalNot recorded']);
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect(m.startImpl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Long-term' }));
    expect((await sheetCondition()).dataset.section).toBe('open');
    expect(m.startImpl).toHaveBeenCalledWith('rental-lt-passenger');
  });

  it('an unknown vehicle type asks Passenger or Commercial', async () => {
    m.startImpl.mockResolvedValue({ ...EXCHANGE, voucherType: 'exchange-commercial' });
    block(card({ vehicleType: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect(screen.getByRole('heading', { name: 'Passenger or commercial?' })).toBeTruthy();
    expect(m.startImpl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
    await sheetCondition();
    expect(m.startImpl).toHaveBeenCalledWith('exchange-commercial');
  });

  it('a voucher that exists opens the sheet on the selected stage and links to the voucher', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block();
    fireEvent.click(chips()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await sheetCondition()).dataset.section).toBe('cust-out');
    expect(m.startImpl).not.toHaveBeenCalled();
  });

  it('Done closes the sheet, refreshes the chips and returns focus to Mark damage', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block();
    const opener = screen.getByRole('button', { name: 'Mark damage' });
    fireEvent.click(opener);
    await sheetCondition();
    const done = within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' });
    // Focus lands on Done, not on a reading field (no keyboard popping up on open).
    await waitFor(() => expect(document.activeElement).toBe(done));
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.refresh).toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('Escape closes the sheet', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block();
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    await sheetCondition();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.refresh).toHaveBeenCalled();
  });

  it('the block is editable while the job form is read-only', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    const noMileage = { lastServiceKm: null, lastServiceDate: null, nextServiceKm: null, currentKm: null, required: false, onEnter: vi.fn() };
    wrap(
      <VehicleSection
        form={EMPTY_FORM}
        set={vi.fn()}
        fieldErrors={{}}
        locked
        hideReplacement
        rentalLabels={false}
        mileage={noMileage}
        view={{ status: 'locked', summary: null, defaultOpen: true }}
        condition={<JobConditionBlock card={card()} ccrName="Tan Ah Kow" viewerOnly={false} />}
      />,
    );
    expect(screen.getByText('Read only')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await sheetCondition()).dataset.readonly).toBe('false');
  });

  it('viewerOnly makes the sheet read-only', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block(card(), true);
    expect(screen.queryByRole('button', { name: 'Mark damage' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View marks' }));
    expect((await sheetCondition()).dataset.readonly).toBe('true');
  });

  it('viewerOnly never starts a voucher', () => {
    block(card(), true);
    expect(screen.queryByRole('button', { name: 'Mark damage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'View marks' })).toBeNull();
  });

  it("a signed stage's chip says Signed and its sheet is read-only", async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    m.conditions = new Map([['cust-in', signedSection('cust-in', [mark('a', 'NEW'), mark('b', 'PRE_EXISTING'), mark('c', 'PRE_EXISTING')])]]);
    block();
    expect(pressed()?.textContent).toBe('Customer car · InSigned · 3 marks');
    fireEvent.click(screen.getByRole('button', { name: 'View marks' }));
    expect((await sheetCondition()).dataset.readonly).toBe('true');
  });

  it('an issued voucher opens read-only', async () => {
    m.initial = { kind: 'ready', voucher: { ...EXCHANGE, status: 'ISSUED' } };
    block();
    fireEvent.click(screen.getByRole('button', { name: 'View marks' }));
    expect((await sheetCondition()).dataset.readonly).toBe('true');
  });

  it('a voucher on another kind of form shows no chips, only the link', () => {
    m.initial = { kind: 'ready', voucher: { ...EXCHANGE, voucherType: 'pre-open-check' } };
    block();
    expect(screen.queryByRole('group', { name: 'Stage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark damage' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open voucher' })).toBeTruthy();
  });

  it('unreachable says so and Try again refetches the voucher', async () => {
    m.initial = { kind: 'unreachable' };
    block();
    expect(screen.getByText('Could not load vehicle condition. Check your connection.')).toBeTruthy();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mobile-job-voucher', '77'] });
  });

  describe('Open voucher', () => {
    function deferred() {
      let resolve: (ok: boolean) => void = () => {};
      const promise = new Promise<boolean>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    }

    beforeEach(() => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
    });

    it('Open voucher waits for the job form to save, then opens the voucher', async () => {
      const save = deferred();
      const onBeforeLeave = vi.fn(() => save.promise);
      block(card(), false, onBeforeLeave);
      fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      const busy = screen.getByRole('button', { name: 'Saving job…' });
      expect(busy.getAttribute('aria-busy')).toBe('true');
      fireEvent.click(busy);
      expect(onBeforeLeave).toHaveBeenCalledTimes(1);
      expect(m.push).not.toHaveBeenCalled();
      await act(async () => save.resolve(true));
      expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=5');
    });

    it('a failed save keeps the driver on the job form', async () => {
      const onBeforeLeave = vi.fn(async () => false);
      block(card(), false, onBeforeLeave);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      });
      expect(onBeforeLeave).toHaveBeenCalledTimes(1);
      expect(m.push).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Open voucher' }).getAttribute('aria-busy')).toBeNull();
    });

    it('with no leave handler it opens the voucher straight away', () => {
      block();
      fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=5');
    });
  });
  describe('No new damage', () => {
    const COLLECTED = { checkpoint: 'COLLECTED', odometer: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-11-20T01:12:00.000Z' };
    const open = (sectionKey = 'cust-in'): ConditionsSection => ({ sectionKey, role: 'CHECK_IN', locked: false, condition: null, baseline: null });
    const prefillFor = (sectionKey: string, readings: unknown) => ({
      sectionKey, role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB1234A', vehicleModel: null, diagramType: 'CAR', readings,
    });
    const recorded = (sectionKey: string, marks: ApiMark[]): ConditionsSection => ({
      ...signedSection(sectionKey, marks), locked: false,
      condition: { ...signedSection(sectionKey, marks).condition!, lockedAt: null },
    });
    const noNewDamage = () => screen.getByRole('button', { name: 'No new damage' });

    beforeEach(() => {
      m.conditions = new Map([['cust-in', open()], ['cust-out', open('cust-out')]]);
      m.prefill = new Map([['cust-in', prefillFor('cust-in', COLLECTED)]]);
      // The server has it once the save lands.
      m.save.mockImplementation(async (_voucherId: string, sectionKey: string) => {
        m.conditions = new Map([...m.conditions, [sectionKey, recorded(sectionKey, [])]]);
        return { status: 'saved', data: { condition: {}, compare: {} } };
      });
    });

    it('one tap saves and the chip says No new damage', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      expect(pressed()?.textContent).toBe('Customer car · InNot recorded');
      fireEvent.click(noNewDamage());
      expect((await screen.findByText('Saved — no new damage.')).closest('[role="status"]')).toBeTruthy();
      expect(m.save).toHaveBeenCalledTimes(1);
      const [voucherId, sectionKey, payload] = m.save.mock.calls[0];
      expect([voucherId, sectionKey]).toEqual(['5', 'cust-in']);
      expect(payload).toMatchObject({ odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, marks: [] });
      expect(m.saveConfirm).toHaveBeenCalledWith('5', 'cust-in', { odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null });
      expect(pressed()?.textContent).toBe('Customer car · InNo new damage');
      // Recorded now: the button is gone and nothing opened.
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('saves under the id the marking sheet will adopt', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      fireEvent.click(noNewDamage());
      await waitFor(() => expect(m.save).toHaveBeenCalled());
      // The same scope SectionCondition mints under (conditionClientIdScope), so the sheet opens on this record.
      expect(m.save.mock.calls[0][2].id).toBe('minted:condition:5:cust-in');
    });

    it('with no reading the sheet opens and nothing is saved', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.prefill = new Map([['cust-in', prefillFor('cust-in', null)]]);
      block();
      fireEvent.click(noNewDamage());
      const sheet = await sheetCondition();
      expect(sheet.dataset.section).toBe('cust-in');
      expect(sheet.dataset.readonly).toBe('false');
      expect(m.save).not.toHaveBeenCalled();
      expect(m.saveConfirm).not.toHaveBeenCalled();
    });

    it('the button is absent once the stage has marks', () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.conditions = new Map([['cust-in', recorded('cust-in', [mark('a', 'NEW')])]]);
      block();
      expect(screen.getByRole('button', { name: 'Mark damage' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
    });

    it('a signed stage has no button', () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.conditions = new Map([['cust-in', signedSection('cust-in', [])], ['cust-out', open('cust-out')]]);
      block();
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      // Another stage of the same voucher, not yet recorded, still offers it.
      fireEvent.click(chips()[1]);
      expect(noNewDamage()).toBeTruthy();
    });

    it('a stage with an unsynced phone draft has no button', () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.drafts = new Map([['cust-in', { savedAt: 1, payload: { id: 'd1', marks: [] } }]]);
      block();
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
    });

    it('viewerOnly and an issued voucher have no button', () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block(card(), true);
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      cleanup();
      m.initial = { kind: 'ready', voucher: { ...EXCHANGE, status: 'ISSUED' } };
      block();
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
    });

    it('with no voucher yet it starts one, then saves', async () => {
      block();
      fireEvent.click(noNewDamage());
      await screen.findByText('Saved — no new damage.');
      expect(m.startImpl).toHaveBeenCalledWith('exchange-passenger');
      expect(m.save).toHaveBeenCalledTimes(1);
      expect(m.save.mock.calls[0].slice(0, 2)).toEqual(['5', 'cust-in']);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a failed start saves nothing', async () => {
      m.startImpl.mockRejectedValueOnce(new Error('Connect to start marking for this job. After that it works offline.'));
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('Connect to start marking for this job. After that it works offline.');
      expect(m.save).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      // Try again carries on with what was asked: record "nothing new".
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByText('Saved — no new damage.');
      expect(m.save).toHaveBeenCalledTimes(1);
    });

    it('a queued save reads as saved on this phone', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      // Queued: the server has nothing yet; the phone keeps the payload as a draft.
      m.save.mockImplementation(async (_voucherId: string, sectionKey: string, payload: unknown) => {
        m.drafts = new Map([[sectionKey, { savedAt: 1, payload }]]);
        return { status: 'queued' };
      });
      block();
      fireEvent.click(noNewDamage());
      const note = await screen.findByText('Saved on this phone — it sends when you are back online.');
      expect(note.closest('[role="status"]')).toBeTruthy();
      expect(pressed()?.textContent).toBe('Customer car · InNo new damage · on this phone');
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      expect(m.saveConfirm).toHaveBeenCalledWith('5', 'cust-in', { odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null });
    });

    it('a stage signed meanwhile says so and saves no confirm', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.save.mockResolvedValue({ status: 'locked' });
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('This stage is already signed.');
      expect(m.saveConfirm).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('No new damage never adopts another phone\'s record', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      fireEvent.click(noNewDamage());
      await waitFor(() => expect(m.save).toHaveBeenCalled());
      expect(m.save.mock.calls[0][3]).toEqual({ adoptExistingId: false });
    });

    it('a conflict saves nothing more and opens the sheet', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.save.mockResolvedValue({ status: 'conflict', code: 'ID_CONFLICT' });
      block();
      fireEvent.click(noNewDamage());
      expect((await sheetCondition()).dataset.section).toBe('cust-in');
      expect(m.save).toHaveBeenCalledTimes(1);
      expect(m.saveConfirm).not.toHaveBeenCalled();
      expect(screen.queryByText(/^Saved/)).toBeNull();
    });

    it('a stage recorded on another phone meanwhile is left alone', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      // The chips have not caught up yet; the server already has a condition for the stage.
      const server = new Map(m.conditions);
      server.set('cust-in', recorded('cust-in', [mark('a', 'NEW')]));
      const { mobileApi } = await import('@/lib/mobile/client');
      const fromServer = async (url: string) => ({ sections: [...(url.endsWith('/prefill') ? m.prefill : server).values()] }) as never;
      vi.mocked(mobileApi.get).mockImplementationOnce(fromServer).mockImplementationOnce(fromServer);
      fireEvent.click(noNewDamage());
      expect((await sheetCondition()).dataset.section).toBe('cust-in');
      expect(m.save).not.toHaveBeenCalled();
    });

    it('Mark damage waits while No new damage saves', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      let finish: (v: unknown) => void = () => {};
      m.save.mockImplementation(() => new Promise((r) => { finish = r; }));
      block();
      fireEvent.click(noNewDamage());
      await screen.findByRole('button', { name: 'Saving…' });
      const markDamage = screen.getByRole('button', { name: 'Mark damage' });
      expect(markDamage.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(markDamage);
      expect(screen.queryByRole('dialog')).toBeNull();
      await act(async () => finish({ status: 'queued' }));
      expect(markDamage.getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(markDamage);
      await sheetCondition();
    });

    it('one press at a time', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      let finish: (v: unknown) => void = () => {};
      m.save.mockImplementation(() => new Promise((r) => { finish = r; }));
      block();
      fireEvent.click(noNewDamage());
      const busy = await screen.findByRole('button', { name: 'Saving…' });
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(busy);
      await act(async () => finish({ status: 'queued' }));
      expect(m.save).toHaveBeenCalledTimes(1);
    });
  });
});
