/** @vitest-environment jsdom */
import { onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiMark, ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { JobVoucherState } from '../../_lib/useJobVoucher';
import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';

const m = vi.hoisted(() => ({
  pathname: '/m/assignments/detailing',
  enabled: true,
  initial: { kind: 'none' } as { kind: string; voucher?: unknown },
  startImpl: vi.fn(),
  conditions: new Map<string, unknown>(),
  conditionsError: false,
  push: vi.fn(),
  prefill: new Map<string, unknown>(),
  drafts: new Map<string, unknown>(),
  put: vi.fn(),
  save: vi.fn(),
  submit: vi.fn(),
  idb: new Map<string, string>(),
  idbSet: vi.fn(),
  saveConfirm: vi.fn(),
  conflict: null as string | null,
  kinds: [] as (string | null)[],
  /** Per rental leg: the voucher state and Open link each leg's lookup answers. */
  legs: {} as Record<string, { initial?: { kind: string; voucher?: unknown }; link?: unknown }>,
  options: [] as { leg?: string; plate?: string }[],
}));

// "No new damage" reads the stage fresh from the server, then PUTs it live.
vi.mock('@/lib/mobile/client', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/mobile/client')>()),
  mobileApi: {
    get: vi.fn(async (url: string) => ({
      sections: [...(url.endsWith('/prefill') ? m.prefill : m.conditions).values()],
    })),
    put: m.put,
  },
}));
// The real offline module over a stand-in store and queue: the phone draft is read
// from it, and nothing may be queued or mirrored into it by this button.
vi.mock('@/lib/offline/idbStorage', () => ({
  idbStorage: {
    getItem: vi.fn(async (k: string) => m.idb.get(k) ?? null),
    setItem: m.idbSet,
    removeItem: vi.fn(async (k: string) => void m.idb.delete(k)),
  },
}));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submit }));
// The id SectionCondition mints once per voucher section (localStorage-backed in the app).
vi.mock('@/lib/offline/clientId', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/offline/clientId')>()),
  getStableClientId: (scope: string) => `minted:${scope}`,
}));
vi.mock('@/lib/offline/vehicleCondition', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/offline/vehicleCondition')>()),
  saveConditionOrQueue: m.save,
}));
vi.mock('@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm', () => ({
  saveReadingsConfirm: m.saveConfirm,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }), usePathname: () => m.pathname }));

// A small stand-in for the real hook: same contract (state, start, startError),
// no network. A resolved start makes the voucher ready, a rejected one keeps its reason.
vi.mock('../../_lib/useJobVoucher', async () => {
  const { useState } = await import('react');
  return {
    jobVoucherQueryKey: (jobId: string, kind: string) => ['mobile-job-voucher', jobId, kind],
    useJobVoucher: (_card: unknown, _name: string, outcome?: { code: string } | null, options: { leg?: string; plate?: string } = {}) => {
      m.kinds.push(outcome?.code ?? null);
      m.options.push(options);
      const leg = options.leg ? m.legs[options.leg] : undefined;
      const [state, setState] = useState(m.enabled ? (leg?.initial ?? m.initial) : { kind: 'off' });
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
      return { state, start, prepare: start, starting: false, startError, conflict: m.conflict, link: leg?.link ?? null };
    },
  };
});

// No IndexedDB here: nothing of this phone's is waiting in the offline queue.
vi.mock('@/lib/offline/queue', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/offline/queue')>()),
  listQueued: vi.fn(async () => []),
}));

vi.mock('@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions', async (importActual) => ({
  ...(await importActual<typeof import('@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions')>()),
  useVoucherConditions: (voucherId: string) => ({
    enabled: voucherId !== '',
    loading: false,
    error: m.conditionsError,
    conditions: voucherId === '' ? new Map() : m.conditions,
    prefill: voucherId === '' ? new Map() : m.prefill,
    drafts: voucherId === '' ? new Map() : m.drafts,
    confirms: new Map(),
  }),
}));

vi.mock('@/app/m/(app)/voucher-forms/_components/condition/SectionCondition', () => ({
  default: (p: { voucherId: string; sectionKey: string; readOnly: boolean }) => (
    <div data-testid="section-condition" data-voucher={p.voucherId} data-section={p.sectionKey} data-readonly={String(p.readOnly)} />
  ),
}));

import JobConditionBlock, { JobConditionBlocks } from './JobConditionBlock';
import VehicleSection from '../VehicleSection';
import { EMPTY_FORM } from '../../_lib/formDefaults';

const EXCHANGE: JobVoucherRef = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'DRAFT' };

/** The collect-back visit RTR adds after the collection visit: the job was marked RTR (someone else's legs, so not the caller's visit). */
const RTR_LEG = [{ workshop: 'W', scope: 'Servicing', seq: 1, mine: false, completed: true, unsuccessful: false, collected: true, delivered: true, returned: false, photos: [] }, { workshop: 'W', scope: 'Returning of Vehicle', seq: 2, mine: false, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }];
const rtrCard = (over: Partial<DetailingCard> = {}): DetailingCard => card({ workshopPairs: RTR_LEG as never, ...over });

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
  m.conditionsError = false;
  m.prefill = new Map();
  m.drafts = new Map();
  m.startImpl.mockResolvedValue(EXCHANGE);
  m.legs = {};
  m.options = [];
  m.idb = new Map();
  m.saveConfirm.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('JobConditionBlock', () => {
  it('renders nothing with the flag off', () => {
    // The hook reads the flag and answers `off` (see useJobVoucher.test).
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
    expect(chips().map((b) => b.textContent)).toEqual(['Customer car · InNot recorded', 'Customer car · OutOpens after RTR']);
    cleanup();
    block(card({ replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED' }));
    expect(chips()).toHaveLength(4);
  });

  it('before RTR the return stages are greyed and cannot be picked; once marked RTR they can', () => {
    block(card({ replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED' }));
    const closed = chips().filter((b) => (b as HTMLButtonElement).disabled).map((b) => b.textContent);
    expect(closed).toEqual(['Customer car · OutOpens after RTR', 'Replacement · InOpens after RTR']);
    fireEvent.click(chips()[2]);
    expect(pressed()?.textContent).toContain('Customer car · In');
    cleanup();
    block(rtrCard({ replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED' }));
    expect(chips().filter((b) => (b as HTMLButtonElement).disabled)).toHaveLength(0);
    fireEvent.click(chips()[3]);
    expect(pressed()?.textContent).toContain('Replacement · In');
  });

  it('a return stage already recorded stays open to look at, even before RTR', () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    m.conditions = new Map([['cust-out', signedSection('cust-out', [mark('a', 'NEW')])]]);
    block();
    expect((chips()[1] as HTMLButtonElement).disabled).toBe(false);
    expect(chips()[1].textContent).toContain('Signed');
  });

  it('the stage for now is selected — collection before return, return at READY_RETURN', () => {
    block();
    expect(pressed()?.textContent).toContain('Customer car · In');
    cleanup();
    block(card({ status: 'READY_RETURN' }));
    expect(pressed()?.textContent).toContain('Customer car · Out');
  });

  it('a Close Rental visit opens on the close stage, an Open Rental visit on the open stage', () => {
    const visit = (scope: string) => [{ workshop: '', scope, seq: 1, mine: true, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }];
    block(card({ isOpenRental: true, workshopPairs: visit('Close Rental') as never }));
    expect(pressed()?.textContent).toContain('Close rental');
    cleanup();
    block(card({ isOpenRental: true, workshopPairs: visit('Open Rental') as never }));
    expect(pressed()?.textContent).toContain('Open rental');
  });

  it('a tapped chip becomes the selected stage', () => {
    block(rtrCard());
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
    expect(chips().map((b) => b.textContent)).toEqual(['Open rentalNot recorded', 'Close rentalOpens at Close Rental']);
    expect((chips()[1] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect(m.startImpl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Long-term' }));
    expect((await sheetCondition()).dataset.section).toBe('open');
    expect(m.startImpl).toHaveBeenCalledWith('rental-lt-open-passenger');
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
    block(rtrCard());
    fireEvent.click(chips()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await sheetCondition()).dataset.section).toBe('cust-out');
    expect(m.startImpl).not.toHaveBeenCalled();
  });

  it('Done closes the sheet, re-reads the stages and the phone drafts, and returns focus to Mark damage', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const opener = screen.getByRole('button', { name: 'Mark damage' });
    fireEvent.click(opener);
    await sheetCondition();
    const done = within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' });
    // Focus lands on Done, not on a reading field (no keyboard popping up on open).
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(invalidate).not.toHaveBeenCalled();
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mobile-voucher-conditions', '5'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mobile-voucher-condition-drafts', '5'] });
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('Escape closes the sheet', async () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    block();
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    await sheetCondition();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mobile-voucher-condition-drafts', '5'] });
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

  it('stages that could not be loaded say Could not check, and No new damage is not offered', () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    m.conditionsError = true;
    block();
    expect(chips().map((b) => b.textContent)).toEqual(['Customer car · InCould not check', 'Customer car · OutCould not check']);
    expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
    // Marking itself is still offered.
    expect(screen.getByRole('button', { name: 'Mark damage' })).toBeTruthy();
  });

  it('the selected chip is marked by more than colour, and its label is not shared with the check mark', () => {
    block();
    const selected = pressed() as HTMLElement;
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    const check = selected.querySelector('svg') as SVGElement;
    expect(check).toBeTruthy();
    // The label is its own full-width line; the check sits outside the text flow.
    const label = within(selected).getByText('Customer car · In');
    expect(label.contains(check)).toBe(false);
    expect(label.className).toContain('w-full');
    expect(check.closest('[aria-hidden]')?.className).toContain('absolute');
    expect(chips()[1].querySelector('svg')).toBeNull();
  });

  it('a long status line wraps inside its chip instead of spilling out of it', () => {
    m.initial = { kind: 'ready', voucher: EXCHANGE };
    const twelve = Array.from({ length: 12 }, (_, i) => mark(`m${i}`, 'NEW'));
    m.drafts = new Map([['cust-in', { savedAt: 1, payload: { id: 'd1', marks: twelve } }]]);
    block();
    const selected = pressed() as HTMLElement;
    expect(selected.textContent).toBe('Customer car · In12 marks · 12 new · on this phone');
    // The chip may shrink to its column, and the badge to the chip.
    expect(selected.className.split(' ')).toContain('min-w-0');
    const badge = selected.lastElementChild as HTMLElement;
    const classes = badge.className.split(' ');
    expect(classes).toContain('max-w-full');
    expect(classes).toContain('whitespace-normal');
    expect(classes).not.toContain('whitespace-nowrap');
    expect(classes).not.toContain('shrink-0');
    // It breaks between the parts of the line, each part kept whole where it fits.
    expect([...badge.querySelectorAll('.inline-block')].map((part) => part.textContent)).toEqual(['12 marks', '· 12 new', '· on this phone']);
  });

  it('unreachable says so and Try again refetches the voucher', async () => {
    m.initial = { kind: 'unreachable' };
    block();
    expect(screen.getByText('Could not load vehicle condition. Check your connection.')).toBeTruthy();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mobile-job-voucher', '77', 'exchange'] });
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
      expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=5&from=job');
    });

    it('on a recovery job (Recovery tab) the voucher is marked as opened from the recovery job', async () => {
      m.pathname = '/m/recoveries/job';
      block(card(), false, async () => true);
      fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      await act(async () => undefined);
      expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=5&from=recovery');
      m.pathname = '/m/assignments/detailing';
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
      expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=5&from=job');
    });
  });
  describe('No new damage', () => {
    const COLLECTED = { checkpoint: 'COLLECTED', odometer: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-11-20T01:12:00.000Z' };
    const READINGS = { odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null };
    const PUT_URL = '/api/mobile/voucher-forms/5/conditions/cust-in';
    const open = (sectionKey = 'cust-in'): ConditionsSection => ({ sectionKey, role: 'CHECK_IN', locked: false, condition: null, baseline: null });
    const prefillFor = (sectionKey: string, readings: unknown) => ({
      sectionKey, role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB1234A', vehicleModel: null, diagramType: 'CAR', readings,
    });
    const recorded = (sectionKey: string, marks: ApiMark[]): ConditionsSection => ({
      ...signedSection(sectionKey, marks), locked: false,
      condition: { ...signedSection(sectionKey, marks).condition!, lockedAt: null },
    });
    const noNewDamage = () => screen.getByRole('button', { name: 'No new damage' });
    const conflict = (code: string) => new MobileApiError('Conflict', 409, code);

    beforeEach(() => {
      m.conditions = new Map([['cust-in', open()], ['cust-out', open('cust-out')]]);
      m.prefill = new Map([['cust-in', prefillFor('cust-in', COLLECTED)]]);
      // The server has it once the PUT lands.
      m.put.mockImplementation(async (url: string) => {
        const sectionKey = url.split('/').at(-1) as string;
        m.conditions = new Map([...m.conditions, [sectionKey, recorded(sectionKey, [])]]);
        return { condition: {}, compare: {} };
      });
    });

    it('one tap saves and the chip says No new damage', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      expect(pressed()?.textContent).toBe('Customer car · InNot recorded');
      fireEvent.click(noNewDamage());
      expect((await screen.findByText('Saved')).closest('[role="status"]')).toBeTruthy();
      expect(m.put).toHaveBeenCalledTimes(1);
      const [url, payload] = m.put.mock.calls[0];
      expect(url).toBe(PUT_URL);
      expect(payload).toMatchObject({ ...READINGS, marks: [] });
      expect(m.saveConfirm).toHaveBeenCalledWith('5', 'cust-in', READINGS);
      expect(pressed()?.textContent).toBe('Customer car · InNo new damage');
      // Recorded now: the button is gone and nothing opened.
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('No new damage is sent live and never queued', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      fireEvent.click(noNewDamage());
      await screen.findByText('Saved');
      expect(m.put).toHaveBeenCalledWith(PUT_URL, expect.objectContaining({ id: 'minted:condition:5:cust-in' }));
      expect(m.save).not.toHaveBeenCalled();
      expect(m.submit).not.toHaveBeenCalled();
      // No draft mirror (or anything else) written to the phone's store.
      expect(m.idbSet).not.toHaveBeenCalled();
    });

    it('saves under the id the marking sheet will adopt', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      fireEvent.click(noNewDamage());
      await waitFor(() => expect(m.put).toHaveBeenCalled());
      // The same scope SectionCondition mints under (conditionClientIdScope), so the sheet opens on this record.
      expect(m.put.mock.calls[0][1].id).toBe('minted:condition:5:cust-in');
    });

    it('a failed fresh read saves nothing and opens the sheet', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      const { mobileApi } = await import('@/lib/mobile/client');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      block();
      // The phone's cache says the stage has nothing; the server cannot be read.
      qc.setQueryData(['mobile-voucher-conditions', '5'], [open(), open('cust-out')]);
      qc.setQueryData(['mobile-voucher-prefill', '5'], [prefillFor('cust-in', COLLECTED)]);
      // The server was reached and refused (not a dead link).
      const broken = async () => {
        throw new MobileApiError('Server error', 500);
      };
      vi.mocked(mobileApi.get).mockImplementationOnce(broken).mockImplementationOnce(broken);
      fireEvent.click(noNewDamage());
      expect((await sheetCondition()).dataset.section).toBe('cust-in');
      // No fallback to that cache: nothing sent, nothing queued.
      expect(m.put).not.toHaveBeenCalled();
      expect(m.save).not.toHaveBeenCalled();
      expect(m.saveConfirm).not.toHaveBeenCalled();
    });

    it('an offline read settles at once with the no-connection note and does not open the sheet', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      const { mobileApi } = await import('@/lib/mobile/client');
      const down = async () => {
        throw new MobileNetworkError('Failed to fetch');
      };
      block();
      // The phone knows it is offline, and a refetch of the stages (the one closing
      // the sheet starts) failed and sits paused — it never settles while offline.
      const queryKey = ['mobile-voucher-conditions', '5'];
      onlineManager.setOnline(false);
      const stop = new QueryObserver(qc, { queryKey, queryFn: down, networkMode: 'offlineFirst', retry: 1 }).subscribe(() => {});
      // (after the first failure's retry delay)
      await waitFor(() => expect(qc.getQueryState(queryKey)?.fetchStatus).toBe('paused'), { timeout: 3000 });
      vi.mocked(mobileApi.get).mockImplementationOnce(down).mockImplementationOnce(down);
      try {
        fireEvent.click(noNewDamage());
        expect((await screen.findByRole('alert')).textContent).toBe('No connection. Use Mark damage — it works offline.');
        expect(screen.queryByRole('dialog')).toBeNull();
        // The press settled: the button is back, nothing was sent or kept.
        expect(noNewDamage().getAttribute('aria-disabled')).toBeNull();
        expect(m.put).not.toHaveBeenCalled();
        expect(m.saveConfirm).not.toHaveBeenCalled();
        expect(m.idbSet).not.toHaveBeenCalled();
      } finally {
        stop();
        onlineManager.setOnline(true);
      }
    });

    it('with no connection it saves nothing and says to use Mark damage', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.put.mockRejectedValue(new MobileNetworkError('Failed to fetch'));
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('No connection. Use Mark damage — it works offline.');
      expect(m.saveConfirm).not.toHaveBeenCalled();
      expect(m.idbSet).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a conflict saves nothing more and opens the sheet', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.put.mockRejectedValue(conflict('ID_CONFLICT'));
      block();
      fireEvent.click(noNewDamage());
      expect((await sheetCondition()).dataset.section).toBe('cust-in');
      expect(m.put).toHaveBeenCalledTimes(1);
      expect(m.saveConfirm).not.toHaveBeenCalled();
      expect(screen.queryByText('Saved')).toBeNull();
    });

    it('after a conflict the stage is read again before the sheet opens', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      const { mobileApi } = await import('@/lib/mobile/client');
      m.put.mockRejectedValue(conflict('ID_CONFLICT'));
      block();
      const conditionReads = () => vi.mocked(mobileApi.get).mock.calls.filter(([url]) => String(url).endsWith('/conditions')).length;
      fireEvent.click(noNewDamage());
      await sheetCondition();
      // Once to decide, once more after the refusal: the sheet opens on what the server holds now.
      expect(conditionReads()).toBe(2);
      expect(qc.getQueryData(['mobile-voucher-conditions', '5'])).toEqual([...m.conditions.values()]);
    });

    it('a signed stage answers already signed', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.put.mockRejectedValue(conflict('SECTION_LOCKED'));
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('This stage is already signed.');
      expect(m.saveConfirm).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('any other failure says so plainly and saves nothing', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      m.put.mockRejectedValue(new MobileApiError('Server error', 500));
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('Could not save. Try again.');
      expect(logged).toHaveBeenCalled();
      expect(m.saveConfirm).not.toHaveBeenCalled();
    });

    it('with no reading the sheet opens and nothing is saved', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.prefill = new Map([['cust-in', prefillFor('cust-in', null)]]);
      block();
      fireEvent.click(noNewDamage());
      const sheet = await sheetCondition();
      expect(sheet.dataset.section).toBe('cust-in');
      expect(sheet.dataset.readonly).toBe('false');
      expect(m.put).not.toHaveBeenCalled();
      expect(m.saveConfirm).not.toHaveBeenCalled();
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
      expect(m.put).not.toHaveBeenCalled();
    });

    it('a stage with an unsynced draft on this phone is left alone', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      block();
      // The chips have not caught up; the phone's store already holds a draft for the stage.
      m.idb.set(ownerScopedKey('condition-draft:5:cust-in'), JSON.stringify({ savedAt: 1, payload: { id: 'd1', marks: [] } }));
      fireEvent.click(noNewDamage());
      expect((await sheetCondition()).dataset.section).toBe('cust-in');
      expect(m.put).not.toHaveBeenCalled();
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
      block(rtrCard());
      expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
      // Another stage of the same voucher, not yet recorded, still offers it.
      fireEvent.click(chips()[1]);
      expect(noNewDamage()).toBeTruthy();
    });

    it('a stage with an unsynced phone draft has no button, and its chip says so', () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      m.drafts = new Map([['cust-in', { savedAt: 1, payload: { id: 'd1', marks: [mark('a', 'NEW')] } }]]);
      block();
      expect(pressed()?.textContent).toBe('Customer car · In1 mark · 1 new · on this phone');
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
      await screen.findByText('Saved');
      expect(m.startImpl).toHaveBeenCalledWith('exchange-passenger');
      expect(m.put).toHaveBeenCalledTimes(1);
      expect(m.put.mock.calls[0][0]).toBe(PUT_URL);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a failed start saves nothing', async () => {
      m.startImpl.mockRejectedValueOnce(new Error('Connect to start marking for this job. After that it works offline.'));
      block();
      fireEvent.click(noNewDamage());
      expect((await screen.findByRole('alert')).textContent).toBe('Connect to start marking for this job. After that it works offline.');
      expect(m.put).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      // Try again carries on with what was asked: record "nothing new".
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByText('Saved');
      expect(m.put).toHaveBeenCalledTimes(1);
    });

    it('Mark damage waits while No new damage saves', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      let finish: (v: unknown) => void = () => {};
      m.put.mockImplementation(() => new Promise((r) => { finish = r; }));
      block();
      fireEvent.click(noNewDamage());
      await screen.findByRole('button', { name: 'Saving…' });
      const markDamage = screen.getByRole('button', { name: 'Mark damage' });
      expect(markDamage.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(markDamage);
      expect(screen.queryByRole('dialog')).toBeNull();
      await act(async () => finish({ condition: {}, compare: {} }));
      expect(markDamage.getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(markDamage);
      await sheetCondition();
    });

    it('No new damage waits while the sheet is opening', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      const { listQueued } = await import('@/lib/offline/queue');
      // The press on Mark damage is still bringing the stage up to date.
      let answer: (queued: never[]) => void = () => {};
      vi.mocked(listQueued).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
      block();
      fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
      await screen.findByRole('button', { name: 'Opening…' });
      expect(noNewDamage().getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(noNewDamage());
      expect(screen.queryByRole('button', { name: 'Saving…' })).toBeNull();
      await act(async () => answer([]));
      await sheetCondition();
      expect(m.put).not.toHaveBeenCalled();
    });

    it('one press at a time', async () => {
      m.initial = { kind: 'ready', voucher: EXCHANGE };
      let finish: (v: unknown) => void = () => {};
      m.put.mockImplementation(() => new Promise((r) => { finish = r; }));
      block();
      fireEvent.click(noNewDamage());
      const busy = await screen.findByRole('button', { name: 'Saving…' });
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(busy);
      await act(async () => finish({ condition: {}, compare: {} }));
      expect(m.put).toHaveBeenCalledTimes(1);
    });
  });
});

describe('JobConditionBlock — Service Breakdown Form', () => {
  const recovery = () => card({ detailNo: 'CRSR0000072', visitStarted: false });
  const FIXED = { code: 'RETURNED' as const, outsourceType: null, vendor: null };

  beforeEach(() => {
    m.conflict = null;
    m.kinds = [];
  });

  it('a recovery fixed on site shows the Service Breakdown Form, not damage marking', () => {
    m.initial = { kind: 'none' };
    wrap(<JobConditionBlock card={recovery()} ccrName="Tan" viewerOnly={false} vehicleOutcome={FIXED} />);
    expect(screen.getByRole('heading', { name: 'Service Breakdown Form' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark damage' })).toBeNull();
    expect(m.kinds).toContain('RETURNED');
  });

  it('with no outcome picked a recovery keeps damage marking (today’s exchange form)', () => {
    m.initial = { kind: 'none' };
    wrap(<JobConditionBlock card={recovery()} ccrName="Tan" viewerOnly={false} vehicleOutcome={null} />);
    expect(screen.queryByRole('heading', { name: 'Service Breakdown Form' })).toBeNull();
  });

  it('a recovery fixed on site whose job already has an exchange voucher keeps showing it', () => {
    m.initial = { kind: 'ready', voucher: { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'SIGNED' } };
    wrap(<JobConditionBlock card={recovery()} ccrName="Tan" viewerOnly={false} vehicleOutcome={FIXED} locked />);
    expect(screen.queryByRole('heading', { name: 'Service Breakdown Form' })).toBeNull();
  });

  it('locked with no form: nothing to start', () => {
    m.initial = { kind: 'none' };
    wrap(<JobConditionBlock card={recovery()} ccrName="Tan" viewerOnly={false} vehicleOutcome={FIXED} locked />);
    expect(screen.queryByRole('button', { name: 'Start the form' })).toBeNull();
  });

});

describe('JobConditionBlocks — one block per rental leg', () => {
  const visit = (scope: string) => [{ workshop: '', scope, seq: 1, mine: true, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }];
  const rentalCard = (scope: string, over: Partial<DetailingCard> = {}) => card({ isOpenRental: true, workshopPairs: visit(scope) as never, ...over });
  const blocks = (c: DetailingCard) => wrap(<JobConditionBlocks card={c} ccrName="Tan Ah Kow" viewerOnly={false} />);
  const sections = () => screen.getAllByRole('region');
  const REFUSAL = "Open voucher VF-000123 for SNB1234A isn't signed yet. Ask the office to void it if it was abandoned.";

  it('an Open-Close trip shows an Open rental block and a Close rental block, each with its own stage', () => {
    blocks(rentalCard('Open-Close Rental'));
    expect(sections().map((s) => within(s).getByRole('heading').textContent)).toEqual(['Open rental', 'Close rental']);
    expect(within(sections()[0]).getAllByRole('button', { name: /rental/ }).map((b) => b.textContent)).toEqual(['Open rentalNot recorded']);
    expect(within(sections()[1]).getAllByRole('button', { name: /rental/ }).map((b) => b.textContent)).toEqual(['Close rentalNot recorded']);
    expect(m.options.map((o) => o.leg)).toEqual(expect.arrayContaining(['open', 'close']));
  });

  it('a job that is not a rental keeps its one block', () => {
    blocks(card());
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Vehicle condition']);
    expect(m.options.every((o) => o.leg === undefined)).toBe(true);
  });

  it("a Close whose car's Open voucher is unsigned says so and offers no Start", () => {
    m.legs = { close: { link: { kind: 'unsigned', voucherId: 123, voucherNo: 'VF-000123' } } };
    blocks(rentalCard('Close Rental'));
    expect(screen.getByRole('alert').textContent).toBe(REFUSAL);
    expect(screen.queryByRole('button', { name: 'Mark damage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
  });

  it('a Close that follows a signed Open takes its term — nothing is asked', async () => {
    m.legs = { close: { link: { kind: 'signed', voucherId: 3, voucherNo: 'VF-000003', term: 'lt', twoSection: false } } };
    m.startImpl.mockResolvedValue({ ...EXCHANGE, voucherType: 'rental-lt-close-passenger' });
    blocks(rentalCard('Close Rental'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await sheetCondition()).dataset.section).toBe('close');
    expect(m.startImpl).toHaveBeenCalledWith('rental-lt-close-passenger');
    expect(screen.queryByRole('heading', { name: 'Short-term or long-term rental?' })).toBeNull();
  });

  it('a Close with no Open on record asks Short- or Long-term as today', async () => {
    m.legs = { close: { link: { kind: 'none' } } };
    m.startImpl.mockResolvedValue({ ...EXCHANGE, voucherType: 'rental-st-close-passenger' });
    blocks(rentalCard('Close Rental'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Short-term' }));
    await sheetCondition();
    expect(m.startImpl).toHaveBeenCalledWith('rental-st-close-passenger');
  });

  it('the Open block asks Short- or Long-term and starts an Open voucher', async () => {
    m.startImpl.mockResolvedValue({ ...EXCHANGE, voucherType: 'rental-st-open-passenger' });
    blocks(rentalCard('Open-Close Rental'));
    fireEvent.click(within(sections()[0]).getByRole('button', { name: 'Mark damage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Short-term' }));
    await sheetCondition();
    expect(m.startImpl).toHaveBeenCalledWith('rental-st-open-passenger');
  });

  it('on an Open-Close trip the Close asks for the car coming back before anything starts', async () => {
    blocks(rentalCard('Open-Close Rental'));
    const close = sections()[1];
    expect(within(close).queryByRole('button', { name: 'Mark damage' })).toBeNull();
    const plate = within(close).getByLabelText(/Car coming back/);
    fireEvent.change(plate, { target: { value: 'spc 9289u' } });
    fireEvent.click(within(close).getByRole('button', { name: 'Use this plate' }));
    await waitFor(() => expect(m.options.at(-1)).toMatchObject({ leg: 'close', plate: 'SPC9289U' }));
    expect(within(sections()[1]).getByRole('button', { name: 'Mark damage' })).toBeTruthy();
  });

  it('the refusal on an Open-Close trip names the car coming back', async () => {
    m.legs = { close: { link: { kind: 'unsigned', voucherId: 123, voucherNo: 'VF-000123' } } };
    blocks(rentalCard('Open-Close Rental'));
    // Before a plate is typed the job's own car (going out) is not what the Close follows: no refusal yet.
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(within(sections()[1]).getByLabelText(/Car coming back/), { target: { value: 'SPC9289U' } });
    fireEvent.click(within(sections()[1]).getByRole('button', { name: 'Use this plate' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      "Open voucher VF-000123 for SPC9289U isn't signed yet. Ask the office to void it if it was abandoned.",
    );
  });

  describe('the car coming back field (I1)', () => {
    const closeField = () => within(sections()[1]).getByLabelText(/Car coming back/);
    const useButton = () => within(sections()[1]).getByRole<HTMLButtonElement>('button', { name: 'Use this plate' });
    const askedPlate = () => m.options.filter((o) => o.leg === 'close').at(-1)?.plate ?? '';

    it('leaving the box does not use the plate — only the button or Enter does', async () => {
      blocks(rentalCard('Open-Close Rental'));
      fireEvent.change(closeField(), { target: { value: 'SPC9289U' } });
      fireEvent.blur(closeField());
      expect(askedPlate()).toBe('');
      expect(within(sections()[1]).queryByRole('button', { name: 'Mark damage' })).toBeNull();
      fireEvent.keyDown(closeField(), { key: 'Enter' });
      await waitFor(() => expect(askedPlate()).toBe('SPC9289U'));
    });

    it('a hyphenated plate is accepted and used normalised', async () => {
      blocks(rentalCard('Open-Close Rental'));
      fireEvent.change(closeField(), { target: { value: 'sba-1234a' } });
      expect(useButton().disabled).toBe(false);
      fireEvent.click(useButton());
      await waitFor(() => expect(askedPlate()).toBe('SBA1234A'));
    });

    it('something that is not a plate keeps the button off and says why', () => {
      blocks(rentalCard('Open-Close Rental'));
      fireEvent.change(closeField(), { target: { value: 'not a plate' } });
      expect(useButton().disabled).toBe(true);
      expect(within(sections()[1]).getByText('Enter a valid vehicle plate, e.g. SBA1234A')).toBeTruthy();
      fireEvent.keyDown(closeField(), { key: 'Enter' });
      expect(askedPlate()).toBe('');
    });
  });

  it('a Close-only visit on a job with no vehicle number asks for the car coming back (M5)', async () => {
    blocks(rentalCard('Close Rental', { vehicleNumber: null }));
    const close = screen.getByRole('region');
    expect(within(close).queryByRole('button', { name: 'Mark damage' })).toBeNull();
    fireEvent.change(within(close).getByLabelText(/Car coming back/), { target: { value: 'SPC9289U' } });
    fireEvent.click(within(close).getByRole('button', { name: 'Use this plate' }));
    await waitFor(() => expect(m.options.at(-1)).toMatchObject({ leg: 'close', plate: 'SPC9289U' }));
    expect(within(screen.getByRole('region')).getByRole('button', { name: 'Mark damage' })).toBeTruthy();
  });

  it('a Close-only visit on a job with a vehicle number asks nothing (the job’s car)', () => {
    blocks(rentalCard('Close Rental'));
    expect(screen.queryByLabelText(/Car coming back/)).toBeNull();
  });

  it('a job on an old two-section voucher keeps one block with both stages', () => {
    const twoSection = { kind: 'ready', voucher: { ...EXCHANGE, voucherType: 'rental-lt-passenger' } };
    m.legs = { open: { initial: twoSection }, close: { initial: twoSection } };
    blocks(rentalCard('Open-Close Rental'));
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Vehicle condition']);
    expect(chips().map((b) => b.textContent?.startsWith('Open rental') || b.textContent?.startsWith('Close rental'))).toEqual([true, true]);
  });
});
