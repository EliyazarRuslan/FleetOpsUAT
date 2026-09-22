import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProjectionContext } from './index';

const m = vi.hoisted(() => ({
  onBillSubmitted: vi.fn(),
  onBillApproved: vi.fn(),
  onBillRejected: vi.fn(),
}));

vi.mock('@/server/customerBills', () => ({
  onBillSubmitted: m.onBillSubmitted,
  onBillApproved: m.onBillApproved,
  onBillRejected: m.onBillRejected,
}));

import { customerBillProjector } from './customerBill';

// Single named reference so reference-identity assertions are meaningful —
// proves the projector forwards the SAME transaction-bound request rather
// than opening its own connection (the INTEG-01 regression this test locks).
const fakeRequest = {};

function makeCtx(overrides: Partial<ProjectionContext> = {}): ProjectionContext {
  return {
    request: fakeRequest as ProjectionContext['request'],
    actorUserId: 7,
    reason: 'Late fee',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.onBillApproved.mockResolvedValue(undefined);
  m.onBillRejected.mockResolvedValue(undefined);
});

describe('customerBillProjector.onApprove', () => {
  it('forwards ctx.request by reference as the third argument to onBillApproved', async () => {
    const ctx = makeCtx();

    await customerBillProjector.onComplete!('approved', '5', ctx);

    expect(m.onBillApproved).toHaveBeenCalledWith(5, 7, fakeRequest);
    expect(m.onBillApproved.mock.calls[0][2]).toBe(fakeRequest);
  });

  it('rethrows when onBillApproved rejects, after logging the error', async () => {
    const ctx = makeCtx();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.onBillApproved.mockRejectedValueOnce(new Error('bill not in SUBMITTED state'));

    await expect(customerBillProjector.onComplete!('approved', '5', ctx)).rejects.toThrow(
      'bill not in SUBMITTED state',
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it('is a no-op for a non-numeric objectId — onBillApproved is never called', async () => {
    const ctx = makeCtx();

    await expect(customerBillProjector.onComplete!('approved', 'abc', ctx)).resolves.toBeUndefined();

    expect(m.onBillApproved).not.toHaveBeenCalled();
  });
});

describe('customerBillProjector.onReject', () => {
  it('forwards ctx.request by reference as the fourth argument to onBillRejected', async () => {
    const ctx = makeCtx();

    await customerBillProjector.onComplete!('rejected', '5', ctx);

    expect(m.onBillRejected).toHaveBeenCalledWith(5, 7, 'Late fee', fakeRequest);
    expect(m.onBillRejected.mock.calls[0][3]).toBe(fakeRequest);
  });

  it('rethrows when onBillRejected rejects, after logging the error', async () => {
    const ctx = makeCtx();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.onBillRejected.mockRejectedValueOnce(new Error('bill not in SUBMITTED state'));

    await expect(customerBillProjector.onComplete!('rejected', '5', ctx)).rejects.toThrow(
      'bill not in SUBMITTED state',
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it('is a no-op for a non-numeric objectId — onBillRejected is never called', async () => {
    const ctx = makeCtx();

    await expect(customerBillProjector.onComplete!('rejected', 'abc', ctx)).resolves.toBeUndefined();

    expect(m.onBillRejected).not.toHaveBeenCalled();
  });
});

it('keeps intermediate approval pending, then projects final rejection', async () => {
  await customerBillProjector.onApprove?.('5', makeCtx());
  expect(m.onBillApproved).not.toHaveBeenCalled();
  await customerBillProjector.onComplete?.('rejected', '5', makeCtx());
  expect(m.onBillRejected).toHaveBeenCalledWith(5, 7, 'Late fee', fakeRequest);
});
it('submits inside the workflow start transaction', async () => {
  await customerBillProjector.onStart?.('5', makeCtx());
  expect(m.onBillSubmitted).toHaveBeenCalledWith(5, fakeRequest);
});
