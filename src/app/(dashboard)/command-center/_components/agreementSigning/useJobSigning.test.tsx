// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { call, signingKey, SigningRequestError, useJobSigning } from './useJobSigning';

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const html = (status = 200) => ({ ok: status < 400, status, json: async () => { throw new SyntaxError('Unexpected token <'); } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useJobSigning('JOB 1', enabled), { wrapper });
  return { client, invalidate, hook };
}

describe('call', () => {
  it('returns the answer only for success: true', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: { id: 's1' } }));
    await expect(call('/x')).resolves.toEqual({ success: true, data: { id: 's1' } });
  });

  it('treats a 200 HTML page as a failure and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValue(html());
    await expect(call('/x')).rejects.toThrow('Request failed');
    expect(log).toHaveBeenCalledWith('[agreement-signing] unreadable response', { url: '/x', status: 200 }, expect.any(SyntaxError));
  });

  it('maps codes to friendly messages and keeps the code', async () => {
    fetchMock.mockResolvedValue(answer({ success: false, code: 'AGREEMENT_SIGN_BAD_STATE', error: 'bad' }, 409));
    const err = await call('/x').catch(e => e);
    expect(err).toBeInstanceOf(SigningRequestError);
    expect(err.code).toBe('AGREEMENT_SIGN_BAD_STATE');
    expect(err.message).toBe('This agreement changed in the meantime. Refresh and try again.');
  });

  it('falls back to the route error', async () => {
    fetchMock.mockResolvedValue(answer({ success: false, error: 'Box off the page' }, 400));
    await expect(call('/x')).rejects.toThrow('Box off the page');
  });
});

describe('useJobSigning', () => {
  it('loads the signing from the encoded job route', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: { active: null, history: [], placement: null } }));
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.query.data).toEqual({ active: null, history: [], placement: null }));
    expect(fetchMock).toHaveBeenCalledWith('/api/detailing/JOB%201/agreement-signing', undefined);
  });

  it('does not fetch while disabled', () => {
    setup(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('confirm posts the box and refreshes the signing, tiles and board', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: {} }));
    const { hook, invalidate } = setup(false);
    const body = { signPage: 2, box: { x: 318, y: 570, w: 166, h: 110 } };
    await act(() => hook.result.current.confirm.mutateAsync(body));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/detailing/JOB%201/agreement-signing/confirm');
    expect(init).toMatchObject({ method: 'POST' });
    expect(JSON.parse(init.body)).toEqual(body);
    const keys = invalidate.mock.calls.map(c => c[0]?.queryKey);
    expect(keys).toEqual(expect.arrayContaining([signingKey('JOB 1'), ['detailing-attachments', 'JOB 1'], ['detailing']]));
  });

  it('replace sends the file as form data and returns the new signing id', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: { id: 's2', status: 'placing' } }));
    const { hook } = setup(false);
    const file = new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' });
    let result: { id?: string } | undefined;
    await act(async () => { result = await hook.result.current.replace.mutateAsync(file); });
    expect(result).toMatchObject({ id: 's2' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/detailing/JOB%201/agreement-signing/replace');
    expect((init.body as FormData).get('file')).toBe(file);
  });

  it('void posts the reason', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: {} }));
    const { hook } = setup(false);
    await act(() => hook.result.current.voidSigning.mutateAsync('Wrong customer'));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/detailing/JOB%201/agreement-signing/void');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ reason: 'Wrong customer' });
  });

  it('cancel drops the cached signing at once', async () => {
    fetchMock.mockResolvedValue(answer({ success: true, data: {} }));
    const { hook, client } = setup(false);
    client.setQueryData(signingKey('JOB 1'), { active: { id: 's1' }, history: [], placement: { pages: [] } });
    await act(() => hook.result.current.cancel.mutateAsync());
    expect(client.getQueryData(signingKey('JOB 1'))).toMatchObject({ active: null, placement: null });
  });

  it('refreshes on a stale-state conflict', async () => {
    fetchMock.mockResolvedValue(answer({ success: false, code: 'AGREEMENT_SIGN_BAD_STATE' }, 409));
    const { hook, invalidate } = setup(false);
    await act(() => hook.result.current.retry.mutateAsync().catch(() => {}));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/detailing/JOB%201/agreement-signing/retry-stamp');
    expect(invalidate.mock.calls.map(c => c[0]?.queryKey)).toEqual(expect.arrayContaining([signingKey('JOB 1')]));
  });
});
