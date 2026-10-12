import { describe, it, expect, vi } from 'vitest';
import type { Request as MssqlRequest } from 'mssql';
import { buildAuditWhere } from './buildWhere';

/**
 * Mock just the `input` method of an mssql.Request. buildAuditWhere only
 * touches `input`, so a `Pick<MssqlRequest, 'input'>` shape is sufficient.
 * The real mssql `input` is overloaded (2 or 3 args) and returns `Request`
 * for chaining; we mirror the 3-arg form and return the mock for chaining.
 */
function makeFakeRequest() {
  const calls: Array<{ name: string; value: unknown }> = [];
  const fake = {
    calls,
    input: vi.fn(),
  };
  fake.input.mockImplementation((name: string, _type: unknown, value: unknown) => {
    calls.push({ name, value });
    return fake as unknown as MssqlRequest;
  });
  return fake as typeof fake & Pick<MssqlRequest, 'input'>;
}

describe('buildAuditWhere', () => {
  it('produces no WHERE clause and no bindings when all filters empty', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: '', userId: '', search: '' });
    expect(where).toBe('');
    expect(req.calls).toEqual([]);
  });

  it('binds m0 when only module is provided', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: 'jobs', userId: '', search: '' });
    expect(where).toBe('WHERE module = @m0');
    expect(req.calls).toEqual([{ name: 'm0', value: 'jobs' }]);
  });

  it('binds u0 when only userId is provided (NOT u1)', () => {
    // Regression: the broken count query hardcoded `u1` here, diverging from
    // the data query which used `u0`. Verifying the index resets to 0 when
    // earlier filters are absent.
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: '', userId: '42', search: '' });
    expect(where).toBe('WHERE user_id = @u0');
    expect(req.calls).toEqual([{ name: 'u0', value: 42 }]);
  });

  it('binds q0 when only search is provided (NOT q2)', () => {
    // Regression: the broken count query hardcoded `q2` here even when no
    // module/userId filters were active.
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: '', userId: '', search: 'foo' });
    expect(where).toContain('@q0');
    expect(where).not.toContain('@q1');
    expect(where).not.toContain('@q2');
    expect(req.calls).toEqual([{ name: 'q0', value: '%foo%' }]);
  });

  it('produces identical bind names for two separate requests with the same filters', () => {
    // Critical invariant: the data-query request and the count-query request
    // must agree on parameter names since they execute the same WHERE clause.
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    const filters = { module: '', userId: '7', search: 'abc' };

    const whereA = buildAuditWhere(dataReq, filters);
    const whereB = buildAuditWhere(countReq, filters);

    expect(whereA).toBe(whereB);
    expect(dataReq.calls.map((c) => c.name)).toEqual(countReq.calls.map((c) => c.name));
  });

  it('chains all three filters with AND and contiguous indices', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, {
      module: 'jobs',
      userId: '5',
      search: 'x',
    });
    expect(where).toBe(
      'WHERE module = @m0 AND user_id = @u1 AND ' +
        '(record_id LIKE @q2 OR summary LIKE @q2 OR user_name LIKE @q2 OR field_name LIKE @q2)',
    );
    expect(req.calls.map((c) => c.name)).toEqual(['m0', 'u1', 'q2']);
  });

  it('binds a0 when only action is provided', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: '', userId: '', search: '', action: 'DELETE' });
    expect(where).toBe('WHERE action = @a0');
    expect(req.calls).toEqual([{ name: 'a0', value: 'DELETE' }]);
  });

  it('matches the user filter against both name and email', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, { module: '', userId: '', search: '', user: 'siti' });
    expect(where).toBe(
      'WHERE (user_name LIKE @n0 OR user_email LIKE @n0 OR user_id IN (SELECT id FROM users WHERE full_name LIKE @n0))',
    );
    expect(req.calls).toEqual([{ name: 'n0', value: '%siti%' }]);
  });

  it('binds the date range as an inclusive lower and exclusive upper bound', () => {
    const req = makeFakeRequest();
    const where = buildAuditWhere(req, {
      module: '',
      userId: '',
      search: '',
      from: '2026-07-28T00:00:00.000Z',
      to: '2026-07-29T00:00:00.000Z',
    });
    expect(where).toBe('WHERE created_at >= @f0 AND created_at < @t1');
    expect(req.calls.map((c) => c.name)).toEqual(['f0', 't1']);
    expect(req.calls[0].value).toBeInstanceOf(Date);
    expect((req.calls[0].value as Date).toISOString()).toBe('2026-07-28T00:00:00.000Z');
  });

  it('appends new filters after the original three so existing indices never move', () => {
    // module/userId/search must keep m0/u1/q2 whatever else is active — the
    // bind-name space is the contract between the data and count queries.
    const req = makeFakeRequest();
    buildAuditWhere(req, {
      module: 'jobs',
      userId: '5',
      search: 'x',
      action: 'UPDATE',
      user: 'siti',
      from: '2026-07-01T00:00:00.000Z',
      to: '2026-07-31T00:00:00.000Z',
    });
    expect(req.calls.map((c) => c.name)).toEqual(['m0', 'u1', 'q2', 'a3', 'n4', 'f5', 't6']);
  });

  it('still agrees between two requests once the new filters are active', () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    const filters = {
      module: '',
      userId: '',
      search: 'abc',
      action: 'CREATE',
      from: '2026-07-01T00:00:00.000Z',
    };

    expect(buildAuditWhere(dataReq, filters)).toBe(buildAuditWhere(countReq, filters));
    expect(dataReq.calls.map((c) => c.name)).toEqual(countReq.calls.map((c) => c.name));
  });
});
