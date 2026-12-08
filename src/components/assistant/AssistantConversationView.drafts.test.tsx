// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AssistantConversationView from './AssistantConversationView';
import { ASSISTANT_TABS } from './assistantTabs';
import type { AssistantConversation } from './useAssistantConversation';
import { draftRow } from './jobDrafts/fixtures';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function conversation(over: Partial<AssistantConversation> = {}): AssistantConversation {
  return {
    messages: [
      { id: 'u1', role: 'user', content: 'create job SNR995T' },
      { id: 'a1', role: 'assistant', content: 'Card ready', drafts: { rows: [draftRow({ key: 'r0' })] } },
    ],
    draft: '',
    isSending: false,
    error: null,
    canConfigure: false,
    setDraft: vi.fn(),
    send: vi.fn(),
    clear: vi.fn(),
    updateDraftRow: vi.fn(),
    addNote: vi.fn(),
    ...over,
  };
}

describe('assistant conversation with a job draft card', () => {
  it('renders the card under the assistant reply and records create progress on that message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { id: 'j', effectiveSlot: '0930', movedToWaitlist: false } }), { status: 201 })));
    const conv = conversation();
    render(<AssistantConversationView tab={ASSISTANT_TABS[0]} conversation={conv} firstName="Ann" inputId="in" />);
    expect(screen.getByText('Card ready')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 job' }));
    await vi.waitFor(() => expect(conv.addNote).toHaveBeenCalledWith('Created 1 job: SNR995T 09:30.'));
    expect(conv.updateDraftRow).toHaveBeenCalledWith('a1', 'r0', { phase: 'created', lane: '0930', movedToWaitlist: false });
  });

  it('shows no card on a plain reply', () => {
    const conv = conversation({ messages: [{ id: 'a1', role: 'assistant', content: 'Created SNR995T' }] });
    render(<AssistantConversationView tab={ASSISTANT_TABS[0]} conversation={conv} firstName="Ann" inputId="in" />);
    expect(screen.queryByRole('button', { name: /Create \d job/ })).toBeNull();
  });
});

describe('only the newest draft card can create', () => {
  it('freezes an older card once a newer draft arrives', () => {
    const conv = conversation({
      messages: [
        { id: 'u1', role: 'user', content: 'create jobs' },
        { id: 'a1', role: 'assistant', content: 'First card', drafts: { rows: [draftRow({ key: 'r0', vehicleNumber: 'OLD1A' })] } },
        { id: 'u2', role: 'user', content: 'replacement yes for the rest' },
        { id: 'a2', role: 'assistant', content: 'Second card', drafts: { rows: [draftRow({ key: 'r0', vehicleNumber: 'NEW2B' })] } },
      ],
    });
    render(<AssistantConversationView tab={ASSISTANT_TABS[0]} conversation={conv} firstName="Ann" inputId="in" />);
    expect(screen.getAllByRole('button', { name: /^Create \d+ jobs?$/ })).toHaveLength(1);
    expect(screen.queryByRole('checkbox', { name: 'Create OLD1A' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit OLD1A' })).toBeNull();
    expect(screen.getByText(/Replaced by the newer draft below/)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Create NEW2B' })).toBeTruthy();
  });
});
