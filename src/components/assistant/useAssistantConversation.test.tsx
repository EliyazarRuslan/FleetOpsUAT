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

describe('job drafts on assistant messages', () => {
  const drafts = { rows: [{ key: 'r0', vehicleNumber: 'SNR995T', status: 'ready' }] };
  const draftReply = () => new Response(JSON.stringify({ success: true, data: { reply: 'Card ready', drafts } }), { status: 200 });

  it('keeps the drafts on the assistant message and sends only text to the server', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => draftReply());
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    await act(async () => { await result.current.send('create job SNR995T'); });
    const assistant = result.current.messages[1];
    expect(assistant.drafts?.rows[0]).toMatchObject(drafts.rows[0]);
    await act(async () => { await result.current.send('thanks'); });
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    for (const m of body.messages) expect(Object.keys(m).sort()).toEqual(['content', 'role']);
  });

  it('saves per-row create state and the summary note, and both survive a reload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => draftReply()));
    const { result, unmount } = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    await act(async () => { await result.current.send('create job SNR995T'); });
    const id = result.current.messages[1].id;
    act(() => result.current.updateDraftRow(id, 'r0', { phase: 'created', lane: '0930', movedToWaitlist: false }));
    act(() => result.current.addNote('Created 1 job: SNR995T 09:30.'));
    unmount();
    const again = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    const [, card, note] = again.result.current.messages;
    expect(card.draftState).toEqual({ r0: { phase: 'created', lane: '0930', movedToWaitlist: false } });
    expect(note).toMatchObject({ role: 'assistant', content: 'Created 1 job: SNR995T 09:30.' });
  });

  it('a row still creating when the page closed reloads as failed, never idle', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => draftReply()));
    const { result, unmount } = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    await act(async () => { await result.current.send('create job SNR995T'); });
    const id = result.current.messages[1].id;
    act(() => result.current.updateDraftRow(id, 'r0', { phase: 'creating' }));
    unmount();
    const again = renderHook(() => useAssistantConversation(ASSISTANT_TABS[0], 1));
    expect(again.result.current.messages[1].draftState?.r0).toEqual({
      phase: 'failed',
      error: 'Interrupted — check the board before trying again',
    });
  });
});
