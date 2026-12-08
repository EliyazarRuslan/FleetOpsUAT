/** @vitest-environment jsdom */
// The job block against the real stack — the real useJobVoucher,
// useVoucherConditions, SectionCondition / VehicleConditionCard, autosave,
// saveConditionOrQueue, submitOrQueue and offline queue. Only the network
// (fetch) and IndexedDB (fake-indexeddb) are stand-ins, plus the device GPS
// and the router.
import 'fake-indexeddb/auto';
import { onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { createMobileQueryClient } from '@/lib/offline/queryPersistence';
import { clearQueue, enqueue, listQueued } from '@/lib/offline/queue';
import { conditionQueueId, loadConditionDraft, VEHICLE_CONDITION_KIND, type ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { ApiCondition } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { resetConditionGates } from '@/app/m/(app)/voucher-forms/_components/condition/conditionGate';
import { installPointerEvent, stubSvgBox } from '@/app/m/(app)/voucher-forms/_components/condition/conditionTestUtils';
import JobConditionBlock from './JobConditionBlock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/m/assignments/detailing' }));
vi.mock('@/lib/mobile/currentPosition', () => ({
  useCapturePosition: () => ({ capture: async () => ({ status: 'UNAVAILABLE' }), last: null, pending: false }),
}));

interface Gate {
  promise: Promise<void>;
  open: () => void;
}
function gate(): Gate {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** The server as the phone sees it: one draft exchange voucher and its stages. */
const server = {
  voucherId: 100,
  stages: new Map<string, ApiCondition>(),
  /** No network at all: every request fails like a dead link. */
  down: false,
  /** GET /conditions answers 500. */
  conditionsBroken: false,
  puts: [] as ConditionPayload[],
  /** Each PUT waits for the next gate here, when there is one (a slow link). */
  putGates: [] as Gate[],
  /** GET /conditions waits here once a stage has been saved (a slow re-read after a landing). */
  rereadGate: null as Gate | null,
  /** Every GET /conditions waits here (a slow link with nothing new on the server). */
  readGate: null as Gate | null,
};

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const sections = () =>
  ['cust-in', 'cust-out'].map((sectionKey) => ({
    sectionKey, role: sectionKey === 'cust-in' ? 'CHECK_IN' : 'CHECK_OUT', locked: false, baseline: null,
    condition: server.stages.get(sectionKey) ?? null,
  }));
const PREFILL = {
  sectionKey: 'cust-in', role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB1234A', vehicleModel: null, diagramType: 'CAR',
  readings: { checkpoint: 'COLLECTED', odometer: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-11-20T01:12:00.000Z' },
};

async function put(url: string, init: RequestInit): Promise<Response> {
  const payload = JSON.parse(String(init.body)) as ConditionPayload;
  server.puts.push(payload);
  await server.putGates.shift()?.promise;
  if (server.down) throw new TypeError('Failed to fetch');
  const condition: ApiCondition = {
    id: payload.id, diagramType: 'CAR', vehicleNumber: 'SNB1234A', odometerKm: payload.odometerKm ?? null,
    energy: payload.energy ?? null, fuelEighths: payload.fuelEighths ?? null, batteryPct: payload.batteryPct ?? null,
    remarks: '', capturedAt: payload.capturedAt ?? null, lockedAt: null, marks: payload.marks as ApiCondition['marks'],
  };
  server.stages.set(decodeURIComponent(url.split('/').at(-1) as string), condition);
  return ok({ condition, compare: {} });
}

async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  if (server.down) throw new TypeError('Failed to fetch');
  const url = String(input);
  if (url.includes('/assignments/')) {
    return ok({ voucher: { id: server.voucherId, voucherNo: 'VF-000100', voucherType: 'exchange-passenger', status: 'DRAFT' } });
  }
  if (init.method === 'PUT') return put(url, init);
  if (url.endsWith('/prefill')) return ok({ sections: [PREFILL] });
  // The server answers with what it holds when the request arrives; a slow link only delays the answer.
  const answer = server.conditionsBroken ? null : sections();
  const afterSave = server.stages.size > 0;
  await server.readGate?.promise;
  if (afterSave) await server.rereadGate?.promise;
  if (server.down) throw new TypeError('Failed to fetch');
  return answer ? ok({ sections: answer }) : new Response(JSON.stringify({ success: false, error: 'boom' }), { status: 500 });
}

/** jsdom here ships no working `window.localStorage` (see auth.test.tsx): a minimal in-memory one. */
function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

let online = true;
function goOffline() {
  online = false;
  server.down = true;
  onlineManager.setOnline(false);
}
function goOnline() {
  online = true;
  server.down = false;
  onlineManager.setOnline(true);
}

// Marked RTR (its collect-back visit is on the job after the collection visit, both someone else's), so both stages can be picked.
const CARD = {
  id: '77', vehicleNumber: 'SNB1234A', vehicleType: 'Sedan', replacementVehicle: null, replacementDecision: null,
  status: 'IN_PROGRESS', isOpenRental: false,
  workshopPairs: [{ workshop: 'W', scope: 'Servicing', seq: 1, mine: false, completed: true, unsuccessful: false, collected: true, delivered: true, returned: false, photos: [] }, { workshop: 'W', scope: 'Returning of Vehicle', seq: 2, mine: false, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }],
} as unknown as DetailingCard;

let qc: QueryClient;
const ui = () => (
  <QueryClientProvider client={qc}>
    <JobConditionBlock card={CARD} ccrName="Tan Ah Kow" viewerOnly={false} />
  </QueryClientProvider>
);
/** Mounted with the voucher's stages read from the server: nothing recorded yet, so No new damage is offered. */
async function mountBlock() {
  const view = render(ui());
  await screen.findByRole('button', { name: 'No new damage' });
  return view;
}

const voucherId = () => String(server.voucherId);
const stageChips = () => within(screen.getByRole('group', { name: 'Stage' })).getAllByRole('button');
const chip = () => stageChips()[0];
const conditionReads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/conditions')).length;
const jobSheet = () => screen.findByRole('dialog', { name: 'Customer car · In' });
const sheetIsClosed = () => expect(screen.queryByRole('dialog')).toBeNull();
/** Well past any read of the phone's own stores: the sheet is being held shut, not just slow to mount. */
async function stillShut() {
  await new Promise((resolve) => setTimeout(resolve, 400));
  sheetIsClosed();
  expect(screen.getByRole('button', { name: 'Opening…' })).toBeTruthy();
}
const marks = () => screen.queryAllByRole('button', { name: /^\d+ · .* view$/ });
const lastPut = () => server.puts.at(-1) as ConditionPayload;

async function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
  return jobSheet();
}
function addMark() {
  fireEvent.click(screen.getByRole('button', { name: 'Add mark on Top view' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save mark' }));
}
async function done() {
  fireEvent.click(within(await jobSheet()).getByRole('button', { name: 'Done' }));
  await waitFor(sheetIsClosed);
}
const queuedMarks = async () => {
  const item = (await listQueued()).find((i) => i.id === conditionQueueId(voucherId(), 'cust-in'));
  return (item?.body as ConditionPayload | undefined)?.marks.length ?? null;
};

beforeAll(() => {
  installPointerEvent();
  stubSvgBox();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
});
beforeEach(async () => {
  vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '1');
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  // jsdom has no CSS.escape (the marks editor returns focus to a pin by its id).
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage() });
  // A signed-in driver: the queue and the phone copies are kept per owner.
  window.localStorage.setItem('fleetops_mobile_token', `h.${btoa(JSON.stringify({ sub: 'u1', type: 'mobile' }))}.s`);
  // A voucher of its own per test: nothing on the phone carries over.
  Object.assign(server, { voucherId: server.voucherId + 1, stages: new Map(), down: false, conditionsBroken: false, puts: [], putGates: [], rereadGate: null, readGate: null });
  online = true;
  onlineManager.setOnline(true);
  resetConditionGates();
  await clearQueue();
  qc = createMobileQueryClient();
});
afterEach(() => {
  cleanup();
  qc.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('marks made in the job sheet survive closing it', () => {
  it('offline: a mark made in the sheet is still there when the sheet is reopened, and the chip says · on this phone', async () => {
    await mountBlock();
    expect(chip().textContent).toBe('Customer car · InNot recorded');
    goOffline();
    await openSheet();
    addMark();
    expect(marks()).toHaveLength(1);
    await done();

    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new · on this phone'));
    // Something is recorded for the stage: "No new damage" is no longer offered.
    expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
    expect(await queuedMarks()).toBe(1);

    await openSheet();
    expect(marks()).toHaveLength(1);
  });

  it('offline: a second edit keeps the first mark', async () => {
    await mountBlock();
    goOffline();
    await openSheet();
    addMark();
    await done();
    await waitFor(async () => expect(await queuedMarks()).toBe(1));

    await openSheet();
    addMark();
    expect(marks()).toHaveLength(2);
    await done();

    // Latest wins per voucher + section — and the latest holds both marks.
    await waitFor(async () => expect(await queuedMarks()).toBe(2));
    expect((await loadConditionDraft(voucherId(), 'cust-in'))?.payload.marks).toHaveLength(2);
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In2 marks · 2 new · on this phone'));
  });

  it('slow link: reopening before the save lands shows the mark and the next save keeps it', async () => {
    const landing = gate();
    server.putGates.push(landing);
    await mountBlock();
    await openSheet();
    addMark();
    await done();
    // The save is on the wire, not on the server yet.
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.stages.has('cust-in')).toBe(false);
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new · on this phone'));

    await openSheet();
    expect(marks()).toHaveLength(1);

    // It lands and the stage is re-read while the sheet is open: the mark stays.
    landing.open();
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new'));
    expect(marks()).toHaveLength(1);

    addMark();
    await done();
    await waitFor(() => expect(server.puts).toHaveLength(2));
    expect(lastPut().marks).toHaveLength(2);
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In2 marks · 2 new'));
  });

  it('back on the job later, the chip and the sheet still show what is on this phone', async () => {
    const first = await mountBlock();
    goOffline();
    await openSheet();
    addMark();
    await done();
    await waitFor(async () => expect(await queuedMarks()).toBe(1));
    // The driver leaves the job form and comes back in the same session.
    first.unmount();

    render(ui());
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new · on this phone'));
    await openSheet();
    expect(marks()).toHaveLength(1);
  });
});

describe('the sheet never opens on a copy older than what this phone saved', () => {
  it('a slow refresh with nothing saved since the last read does not hold the sheet shut', async () => {
    await mountBlock();
    await openSheet();
    // Looked, changed nothing; the refresh that Done starts crawls.
    const slow = gate();
    server.readGate = slow;
    await done();
    await waitFor(() => expect(qc.getQueryState(['mobile-voucher-conditions', voucherId()])?.fetchStatus).toBe('fetching'));

    await openSheet();
    expect(marks()).toHaveLength(0);
    expect(server.puts).toHaveLength(0);
    slow.open();
    await done();
  });


  it('a save that landed while the stage is being re-read: the sheet waits for the re-read', async () => {
    await mountBlock();
    await openSheet();
    addMark();
    const reread = gate();
    server.rereadGate = reread;
    await done();
    // Landed: the phone copy is gone and the server copy has not been read back yet.
    await waitFor(() => expect(server.stages.get('cust-in')?.marks).toHaveLength(1));
    await waitFor(async () => expect(await loadConditionDraft(voucherId(), 'cust-in')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    await screen.findByRole('button', { name: 'Opening…' });
    await stillShut();

    reread.open();
    await jobSheet();
    expect(marks()).toHaveLength(1);
  });

  it('a save that landed but could not be read back: the stage is read again, and the sheet stays shut if that fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await mountBlock();
    await openSheet();
    addMark();
    server.conditionsBroken = true;
    await done();
    await waitFor(() => expect(server.stages.get('cust-in')?.marks).toHaveLength(1));
    await waitFor(async () => expect(await loadConditionDraft(voucherId(), 'cust-in')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toBe('Could not load the latest saved marks. Connect and try again.');
    sheetIsClosed();

    server.conditionsBroken = false;
    await openSheet();
    expect(marks()).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    logged.mockRestore();
  }, 15_000);

  it('two saves on the wire at once: the sheet waits for the later one, whose phone copy the earlier landing removed', async () => {
    const [first, second] = [gate(), gate()];
    server.putGates.push(first, second);
    await mountBlock();
    await openSheet();
    addMark();
    // The autosave sends the first mark (held on the slow link)…
    await waitFor(() => expect(server.puts).toHaveLength(1), { timeout: 4000 });
    // …and Done sends the second while the first is still on the wire.
    addMark();
    await done();
    await waitFor(() => expect(server.puts).toHaveLength(2));
    first.open();
    await waitFor(() => expect(server.stages.get('cust-in')?.marks).toHaveLength(1));
    await waitFor(async () => expect(await loadConditionDraft(voucherId(), 'cust-in')).toBeNull());
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new'));

    fireEvent.click(screen.getByRole('button', { name: 'Mark damage' }));
    await screen.findByRole('button', { name: 'Opening…' });
    await stillShut();

    second.open();
    await jobSheet();
    expect(marks()).toHaveLength(2);
    addMark();
    await done();
    await waitFor(() => expect(server.puts).toHaveLength(3));
    expect(lastPut().marks).toHaveLength(3);
  }, 15_000);

  it('a queued save with no phone copy left: the sheet opens on the queued marks', async () => {
    const mark = { id: '00000000-0000-4000-8000-000000000001', view: 'TOP', x: 0.5, y: 0.5, damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'NEW', baselineMarkId: null };
    await enqueue({
      id: conditionQueueId(voucherId(), 'cust-in'), ownerId: 'u1', method: 'PUT', kind: VEHICLE_CONDITION_KIND, createdAt: Date.now(),
      url: `/api/mobile/voucher-forms/${voucherId()}/conditions/cust-in`,
      body: { id: '00000000-0000-4000-8000-000000000002', odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, remarks: '', gps: { status: 'UNAVAILABLE' }, capturedAt: '2026-11-20T01:30:00.000Z', marks: [mark] },
    });
    await mountBlock();
    goOffline();
    await openSheet();
    expect(marks()).toHaveLength(1);
    await waitFor(() => expect(chip().textContent).toBe('Customer car · In1 mark · 1 new · on this phone'));
    expect(screen.queryByRole('button', { name: 'No new damage' })).toBeNull();
  });
});

describe('the sheet opens only on a stage read in this session', () => {
  const MARK = { id: '00000000-0000-4000-8000-000000000011', view: 'TOP', x: 0.5, y: 0.5, damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'NEW', baselineMarkId: null };
  /**
   * What an offline reload leaves: the job's voucher ref (it is persisted), no
   * conditions (they never are), and no phone draft — the earlier save landed,
   * so the server holds a mark this session has never read.
   */
  function reloadedOffline() {
    server.stages.set('cust-in', {
      id: '00000000-0000-4000-8000-000000000012', diagramType: 'CAR', vehicleNumber: 'SNB1234A', odometerKm: 41200, energy: 'FUEL',
      fuelEighths: 6, batteryPct: null, remarks: '', capturedAt: null, lockedAt: null, marks: [MARK] as ApiCondition['marks'],
    });
    goOffline();
    qc.setQueryData(['mobile-job-voucher', '77', 'exchange'], { id: server.voucherId, voucherNo: 'VF-000100', voucherType: 'exchange-passenger', status: 'DRAFT' });
    render(ui());
  }
  const CONNECT_ONCE = 'Connect once to load this stage. After that, marking works offline.';

  it('after an offline reload the sheet does not open on a stage it has not read, and says to connect once', async () => {
    reloadedOffline();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark damage' }));
    expect((await screen.findByRole('alert')).textContent).toBe(CONNECT_ONCE);
    // No sheet and no marking card: nothing can be saved over the marks the server holds.
    sheetIsClosed();
    expect(document.querySelector('[id^="condition-"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark damage' }).getAttribute('aria-disabled')).toBeNull();
    expect(server.puts).toHaveLength(0);
    expect(await queuedMarks()).toBeNull();
  });

  it('once the stage has been read, marking works offline again', async () => {
    reloadedOffline();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark damage' }));
    expect((await screen.findByRole('alert')).textContent).toBe(CONNECT_ONCE);

    goOnline();
    await openSheet();
    expect(marks()).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    await done();

    goOffline();
    await openSheet();
    expect(marks()).toHaveLength(1);
    addMark();
    await done();
    // The save queued offline keeps the mark the server already had.
    await waitFor(async () => expect(await queuedMarks()).toBe(2));
  });

  it('a stage that lands while another stage is being read is read again before its sheet opens', async () => {
    const landing = gate();
    server.putGates.push(landing);
    await mountBlock();
    await openSheet();
    addMark();
    await done();
    // Customer car · In is saved on the phone and still on the wire.
    await waitFor(() => expect(server.puts).toHaveLength(1));
    await waitFor(() => expect(qc.getQueryState(['mobile-voucher-conditions', voucherId()])?.fetchStatus).toBe('idle'));

    // No new damage on the other stage reads the server; the answer is slow…
    const slow = gate();
    server.readGate = slow;
    const readsBefore = conditionReads();
    fireEvent.click(stageChips()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'No new damage' }));
    await waitFor(() => expect(conditionReads()).toBe(readsBefore + 1));
    // …and the first stage's save lands while it is on its way (its own re-read is slow too).
    landing.open();
    await waitFor(() => expect(server.stages.get('cust-in')?.marks).toHaveLength(1));
    await waitFor(() => expect(conditionReads()).toBe(readsBefore + 2));
    await waitFor(async () => expect(await loadConditionDraft(voucherId(), 'cust-in')).toBeNull());
    // From here on the server cannot be read: only what is already on its way arrives.
    server.conditionsBroken = true;
    server.readGate = null;
    slow.open();

    // The other stage has no reading to confirm, so its sheet opens; close it.
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Customer car · Out' })).getByRole('button', { name: 'Done' }));
    await waitFor(sheetIsClosed);

    // The answer that left the server before the landing was not taken for the stage as it stands.
    fireEvent.click(stageChips()[0]);
    await openSheet();
    expect(marks()).toHaveLength(1);
  });
});

describe('No new damage needs the server', () => {
  it('offline, with a refresh of the stages paused: the press settles with the no-connection note and nothing is sent, queued or opened', async () => {
    await mountBlock();
    goOffline();
    // Closing a sheet offline leaves the stages' refetch paused — the state the press used to hang on.
    await openSheet();
    await done();
    await waitFor(() => expect(qc.getQueryState(['mobile-voucher-conditions', voucherId()])?.fetchStatus).toBe('paused'), { timeout: 3000 });

    fireEvent.click(screen.getByRole('button', { name: 'No new damage' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No connection. Use Mark damage — it works offline.');
    sheetIsClosed();
    expect(screen.getByRole('button', { name: 'No new damage' }).getAttribute('aria-disabled')).toBeNull();
    expect(server.puts).toHaveLength(0);
    expect(await queuedMarks()).toBeNull();
    expect(await loadConditionDraft(voucherId(), 'cust-in')).toBeNull();
  });
});
