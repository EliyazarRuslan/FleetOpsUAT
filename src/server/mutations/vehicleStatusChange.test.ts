import { describe, it, expect, vi, beforeEach } from 'vitest';

// changeVehicleStatus uses the Prisma client (`@/server/db`), the pure
// transition table (`@/server/status/transitions`), and a fire-and-forget
// socket push (`@/server/events`). We mock the DB and the socket push, but use
// the REAL transition table so the validation branches exercise production
// rules rather than a stubbed predicate.
const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  lockVehicle: vi.fn(),
  transaction: vi.fn(),
  txStatusUpdateMany: vi.fn(),
  txStatusCreate: vi.fn(),
  txEventCreate: vi.fn(),
  pushStatusChanged: vi.fn(),
}));

vi.mock('@/server/db', () => ({
  db: {
    vehicleStatus: { findFirst: m.findFirst },
    $transaction: m.transaction,
  },
}));
vi.mock('@/server/events', () => ({
  pushStatusChanged: m.pushStatusChanged,
}));

import { changeVehicleStatus } from './vehicleStatusChange';

// Interactive-transaction double: the real `$transaction(cb)` calls the
// callback with a scoped `tx` client and commits when it resolves / rolls back
// when it rejects. This double invokes the callback with a tx whose writes we
// can assert on, and propagates a thrown error the same way Prisma would after
// rolling back.
const tx = {
   $queryRaw: m.lockVehicle,
  vehicleStatus: { findFirst: m.findFirst, updateMany: m.txStatusUpdateMany, create: m.txStatusCreate },
  vehicleEvent: { create: m.txEventCreate },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.lockVehicle.mockResolvedValue([{ id: "V-1" }]);
  m.transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
  m.txStatusUpdateMany.mockResolvedValue({ count: 1 });
  m.txStatusCreate.mockResolvedValue({ id: 'STATUS-1' });
  m.txEventCreate.mockResolvedValue({});
});

describe('changeVehicleStatus — happy path', () => {
  it('expires the old current status, creates the new one, logs the event, pushes realtime', async () => {
    m.findFirst.mockResolvedValue({ code: 'AVAILABLE' });

    const result = await changeVehicleStatus({
      vehicleId: 'V-1',
      newCode: 'WORKSHOP',
      actorUserId: 7,
      workshopName: 'GBW',
    });

    // Canonical master #1: expire all current rows before creating the new one.
    expect(m.txStatusUpdateMany).toHaveBeenCalledWith({
      where: { vehicleId: 'V-1', isCurrent: true },
      data: { isCurrent: false, expiresAt: expect.any(Date) },
    });
    // Canonical master #2: the new current status row.
    expect(m.txStatusCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        vehicleId: 'V-1',
        code: 'WORKSHOP',
        source: 'MANUAL',
        isCurrent: true,
        workshopName: 'GBW',
        dateOut: expect.any(Date), // non-AVAILABLE with no explicit dateOut → now()
      }),
    });
    // Audit trail row.
    expect(m.txEventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        vehicleId: 'V-1',
        actorUserId: 7,
        eventType: 'STATUS_CHANGED',
        eventSummary: 'Status changed: AVAILABLE → WORKSHOP',
      }),
    });

    // Ordering invariant: expire must run before create (single-current-status).
    expect(m.txStatusUpdateMany.mock.invocationCallOrder[0]).toBeLessThan(
      m.txStatusCreate.mock.invocationCallOrder[0],
    );

    expect(m.pushStatusChanged).toHaveBeenCalledWith({ vehicleId: 'V-1', from: 'AVAILABLE', to: 'WORKSHOP' });
    expect(result).toEqual({ previousCode: 'AVAILABLE', newCode: 'WORKSHOP', statusId: 'STATUS-1' });

    // TODO(P0): changeVehicleStatus maintains ONLY the canonical vehicle_statuses
    // master (+ vehicle_events). It does NOT write the legacy fc_fleet_listing
    // master. See Part-1 report — the "dual-master cascade" for status is not
    // implemented in this function.
  });

  it('AVAILABLE with no explicit dateOut leaves dateOut null', async () => {
    m.findFirst.mockResolvedValue({ code: 'WORKSHOP' });

    await changeVehicleStatus({ vehicleId: 'V-1', newCode: 'AVAILABLE', actorUserId: 1 });

    expect(m.txStatusCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ code: 'AVAILABLE', dateOut: null }),
    });
  });
});

describe('changeVehicleStatus — initial status (no previous)', () => {
  it('skips transition validation and records an "Initial status set" event', async () => {
    m.findFirst.mockResolvedValue(null);

    const result = await changeVehicleStatus({ vehicleId: 'V-2', newCode: 'AVAILABLE', actorUserId: 1 });

    expect(m.txStatusCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ code: 'AVAILABLE', dateOut: null }),
    });
    expect(m.txEventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventSummary: 'Initial status set: AVAILABLE' }),
    });
    expect(result).toEqual({ previousCode: null, newCode: 'AVAILABLE', statusId: 'STATUS-1' });
    expect(m.pushStatusChanged).toHaveBeenCalledWith({ vehicleId: 'V-2', from: null, to: 'AVAILABLE' });
  });
});

describe('changeVehicleStatus — invalid transition', () => {
  it('throws inside the protected transaction without writing or pushing', async () => {
    // WORKSHOP → SHORT_TERM is not an allowed transition.
    m.findFirst.mockResolvedValue({ code: 'WORKSHOP' });

    await expect(
      changeVehicleStatus({ vehicleId: 'V-3', newCode: 'SHORT_TERM', actorUserId: 1 }),
    ).rejects.toThrow('Invalid transition: WORKSHOP → SHORT_TERM');

    expect(m.txStatusCreate).not.toHaveBeenCalled();
    expect(m.pushStatusChanged).not.toHaveBeenCalled();
  });
});

describe('changeVehicleStatus — write failure inside the transaction', () => {
  it('surfaces the error and does not push the realtime event (atomic rollback)', async () => {
    m.findFirst.mockResolvedValue({ code: 'AVAILABLE' });
    m.txStatusCreate.mockRejectedValueOnce(new Error('db write failed'));

    await expect(
      changeVehicleStatus({ vehicleId: 'V-4', newCode: 'WORKSHOP', actorUserId: 1 }),
    ).rejects.toThrow('db write failed');

    // pushStatusChanged runs only after $transaction resolves. Because the
    // interactive transaction rejects (rolls back) on a failed write, the event
    // is never emitted — the second-write failure cannot leak a phantom update.
    expect(m.pushStatusChanged).not.toHaveBeenCalled();
  });
});

describe('changeVehicleStatus — idempotency / repeat call', () => {
  it('a repeated same-status call is rejected as a self-transition; no duplicate current row', async () => {
    // First call: initial set to WORKSHOP (no previous → validation skipped).
    m.findFirst.mockResolvedValueOnce(null);
    await changeVehicleStatus({ vehicleId: 'V-5', newCode: 'WORKSHOP', actorUserId: 1 });
    expect(m.txStatusCreate).toHaveBeenCalledTimes(1);

    // Second call with the SAME target. There is no explicit "already in this
    // state" short-circuit; idempotency emerges from the transition table,
    // which disallows self-transitions (WORKSHOP → WORKSHOP is not allowed).
    m.findFirst.mockResolvedValueOnce({ code: 'WORKSHOP' });
    await expect(
      changeVehicleStatus({ vehicleId: 'V-5', newCode: 'WORKSHOP', actorUserId: 1 }),
    ).rejects.toThrow(/Invalid transition/);

    // No second create → no duplicate current-status row.
    expect(m.txStatusCreate).toHaveBeenCalledTimes(1);
  });
});

describe('changeVehicleStatus — unknown vehicle', () => {
  it('has no explicit existence guard: a missing vehicle is treated as an initial status set', async () => {
    // findFirst returns null both for "brand-new vehicle" and "vehicle does not
    // exist" — the function cannot distinguish them and proceeds to create.
    m.findFirst.mockResolvedValue(null);

    await changeVehicleStatus({ vehicleId: 'GHOST', newCode: 'AVAILABLE', actorUserId: 1 });

    expect(m.txStatusCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ vehicleId: 'GHOST', code: 'AVAILABLE' }),
    });
    // TODO(P0): no friendly unknown-vehicle error. For a truly non-existent
    // vehicle the create relies on the vehicle_statuses → vehicles FK to reject
    // at the DB layer; there is no application-level pre-check.
  });

  it('a DB-level FK rejection on create surfaces to the caller', async () => {
    m.findFirst.mockResolvedValue(null);
    m.txStatusCreate.mockRejectedValueOnce(new Error('FK violation: vehicle_id not found'));

    await expect(
      changeVehicleStatus({ vehicleId: 'GHOST', newCode: 'AVAILABLE', actorUserId: 1 }),
    ).rejects.toThrow('FK violation: vehicle_id not found');
    expect(m.pushStatusChanged).not.toHaveBeenCalled();
  });
});

 it('locks the stable vehicle before reading or validating its current state', async () => {
  m.findFirst.mockResolvedValue({ code: 'WORKSHOP' });
  await expect(changeVehicleStatus({vehicleId:'V-1', newCode:'SHORT_TERM',actorUserId:1})).rejects.toThrow('Invalid transition');
  expect(m.lockVehicle).toHaveBeenCalledOnce();
  expect(m.lockVehicle.mock.invocationCallOrder[0]).toBeLessThan(m.findFirst.mock.invocationCallOrder[0]);
  expect(m.transaction.mock.invocationCallOrder[0]).toBeLessThan(m.findFirst.mock.invocationCallOrder[0]);
 });
