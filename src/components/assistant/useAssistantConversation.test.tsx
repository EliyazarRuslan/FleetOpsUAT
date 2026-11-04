// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_TABS } from './assistantTabs';
import { useAssistantConversation } from './useAssistantConversation';

const reply = () => new Response(JSON.stringify({ success: true, data: { reply: 'ok' } }), { status: 200 });

beforeEach(() => {
  installLocalStorageStub();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useAssistantConversation in-flight guard (L3)', () => {
  it('sends once when send fires twice before a re-render (double Enter)', async () => {
    const fetchMock = vi.fn(async () => reply());
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    const send = result.current.send;
    await act(async () => {
      await Promise.all([send('first'), send('first')]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.messages.map((m) => m.content)).toEqual(['first', 'ok']);
  });

  it('allows the next send after a reply and after a failure', async () => {
    const fetchMock = vi.fn(async () => reply());
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useAssistantConversation(ASSISTANT_TABS[1], 1));
    await act(async () => { await result.current.send('one'); });
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await act(async () => { await result.current.send('two'); });
    expect(result.current.error).toBe('network down');
    await act(async () => { await result.current.send('three'); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });
});
