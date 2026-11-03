// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { useOverlay } from '@/components/providers/useOverlay';
import { AssistantProvider } from './AssistantProvider';
import { useAssistant } from './useAssistant';
import AssistantPanel from './AssistantPanel';
import {
  ASSISTANT_OPEN_KEY, ASSISTANT_TAB_KEY, ASSISTANT_TABS, LEGACY_HISTORY_KEYS, clearAssistantStorage, historyKey,
} from './assistantTabs';

const [FLEETOPS, GENERAL] = ASSISTANT_TABS;

function setDesktop(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? '{}')) as { messages: { content: string }[] };
  const last = body.messages.at(-1)?.content ?? '';
  return new Response(JSON.stringify({ success: true, data: { reply: `${url} answered: ${last}` } }), { status: 200 });
});

function Trigger() {
  const { open, toggle, triggerRef } = useAssistant();
  return (
    <button type="button" ref={triggerRef} aria-expanded={open} onClick={toggle}>
      Ask FleetOps Assistant
    </button>
  );
}

function OverlayProbe() {
  const { activeOverlay, setActiveOverlay } = useOverlay();
  return (
    <>
      <span data-testid="overlay">{activeOverlay ?? 'none'}</span>
      <button type="button" onClick={() => setActiveOverlay('account')}>open account menu</button>
    </>
  );
}

const USER_A = 101;
const USER_B = 202;
const FLEET_KEY = historyKey('fleetops', USER_A);
const GENERAL_KEY = historyKey('general', USER_A);

function renderPanel(userName = 'Mohd Eliyazar', userId = USER_A) {
  return render(
    <OverlayProvider>
      <AssistantProvider>
        <Trigger />
        <OverlayProbe />
        <AssistantPanel userName={userName} userId={userId} />
      </AssistantProvider>
    </OverlayProvider>,
  );
}

const trigger = () => screen.getByRole('button', { name: 'Ask FleetOps Assistant' });
const openPanel = () => fireEvent.click(trigger());
const composer = () => screen.getByRole('textbox', { name: 'Message to assistant' }) as HTMLTextAreaElement;
const typeAndEnter = (text: string, opts: { shiftKey?: boolean } = {}) => {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: 'Enter', ...opts });
};

beforeEach(() => {
  installLocalStorageStub();
  setDesktop(true);
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('opening and closing', () => {
  it('opens and closes from the ✦ trigger, which reports its state', () => {
    renderPanel();
    expect(screen.queryByRole('complementary', { name: 'FleetOps Assistant' })).toBeNull();
    openPanel();
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    openPanel();
    expect(screen.queryByRole('complementary', { name: 'FleetOps Assistant' })).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('moves focus to the composer when opened from the trigger', () => {
    renderPanel();
    openPanel();
    expect(document.activeElement).toBe(composer());
  });

  it('minimize closes the panel and returns focus to the trigger', () => {
    renderPanel();
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Minimize assistant' }));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('opening the panel closes any open popover', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'open account menu' }));
    expect(screen.getByTestId('overlay').textContent).toBe('account');
    openPanel();
    expect(screen.getByTestId('overlay').textContent).toBe('none');
  });

  it('a popover opening does not close the docked panel', () => {
    renderPanel();
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'open account menu' }));
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
  });
});

describe('persisted open state', () => {
  it('restores an open panel after a reload', () => {
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
    renderPanel();
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
  });

  it('does not restore a persisted open panel below lg (no surprise full-screen sheet)', () => {
    setDesktop(false);
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
    renderPanel();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    openPanel();
    expect(screen.getByRole('dialog', { name: 'FleetOps Assistant' })).toBeTruthy();
  });

  it('saves the open state on toggle', () => {
    renderPanel();
    openPanel();
    expect(localStorage.getItem(ASSISTANT_OPEN_KEY)).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Minimize assistant' }));
    expect(localStorage.getItem(ASSISTANT_OPEN_KEY)).toBe('0');
  });

  it('still works when storage throws', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    renderPanel();
    openPanel();
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
  });
});

describe('dock vs sheet', () => {
  it('docks as a non-modal complementary region at lg+', () => {
    renderPanel();
    openPanel();
    const panel = screen.getByRole('complementary', { name: 'FleetOps Assistant' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel.className).not.toMatch(/\bfixed\b/);
    // Not modal: Tab is not trapped, Escape does not close it.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
  });

  it('is a full-screen modal sheet below lg', () => {
    setDesktop(false);
    renderPanel();
    openPanel();
    const sheet = screen.getByRole('dialog', { name: 'FleetOps Assistant' });
    expect(sheet.getAttribute('aria-modal')).toBe('true');
    expect(sheet.className).toMatch(/\bfixed\b/);
    expect(sheet.className).toMatch(/\binset-0\b/);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('closes on Escape in sheet mode and returns focus to the trigger', () => {
    setDesktop(false);
    renderPanel();
    openPanel();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(localStorage.getItem(ASSISTANT_OPEN_KEY)).toBe('0');
  });

  it('traps Tab inside the sheet', () => {
    setDesktop(false);
    renderPanel();
    openPanel();
    const sheet = screen.getByRole('dialog');
    const minimize = within(sheet).getByRole('button', { name: 'Minimize assistant' });
    // From the last tabbable (the composer when the send button is disabled), Tab wraps to the first.
    composer().focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(minimize);
  });
});

describe('header, tabs and aria', () => {
  it('renders the title, the scope pill and a tablist with linked tabpanel', () => {
    renderPanel();
    openPanel();
    const panel = screen.getByRole('complementary', { name: 'FleetOps Assistant' });
    expect(within(panel).getByRole('heading', { name: 'FleetOps Assistant' })).toBeTruthy();
    expect(panel.textContent).toContain('Live data');
    const tablist = within(panel).getByRole('tablist', { name: 'Assistant mode' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['FleetOps', 'General']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');
    const tabpanel = within(panel).getByRole('tabpanel');
    expect(tabpanel.getAttribute('aria-labelledby')).toBe(tabs[0].id);
    expect(tabs[0].getAttribute('aria-controls')).toBe(tabpanel.id);
    const log = within(panel).getByRole('log');
    expect(log.getAttribute('aria-live')).toBe('polite');
  });

  it('switches the pill and copy on the General tab, and supports arrow keys', () => {
    renderPanel();
    openPanel();
    const fleetTab = screen.getByRole('tab', { name: 'FleetOps' });
    fireEvent.keyDown(fleetTab, { key: 'ArrowRight' });
    const generalTab = screen.getByRole('tab', { name: 'General' });
    expect(generalTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(generalTab);
    const panel = screen.getByRole('complementary');
    expect(panel.textContent).toContain('No FleetOps data');
    expect(panel.textContent).not.toContain('Live data');
    expect(composer().placeholder).toBe('Ask anything…');
  });
});

describe('empty state', () => {
  it('greets by first name and lists the FleetOps description and suggestions', () => {
    renderPanel();
    openPanel();
    expect(screen.getByRole('heading', { name: 'Hi Mohd, how can I help?' })).toBeTruthy();
    expect(screen.getByText(FLEETOPS.description)).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Suggested questions' });
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([...FLEETOPS.suggestions]);
    expect(composer().placeholder).toBe('Ask about fleet ops…');
    expect(screen.getByText('Enter to send · Shift+Enter for a new line')).toBeTruthy();
  });

  it('shows the General description and suggestions on the General tab', () => {
    renderPanel();
    openPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByText(GENERAL.description)).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Suggested questions' });
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([...GENERAL.suggestions]);
  });

  it('falls back to a nameless greeting', () => {
    renderPanel('');
    openPanel();
    expect(screen.getByRole('heading', { name: 'How can I help?' })).toBeTruthy();
  });

  it('clicking a suggestion sends it', async () => {
    renderPanel();
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: FLEETOPS.suggestions[0] }));
    await screen.findByText(`/api/chat answered: ${FLEETOPS.suggestions[0]}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('composer', () => {
  it('Enter sends, Shift+Enter does not', async () => {
    renderPanel();
    openPanel();
    typeAndEnter('first line', { shiftKey: true });
    expect(fetchMock).not.toHaveBeenCalled();
    typeAndEnter('which plates are open?');
    await screen.findByText('/api/chat answered: which plates are open?');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(composer().value).toBe('');
  });

  it('disables send while empty and while a reply is pending', async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    renderPanel();
    openPanel();
    const send = () => screen.getByRole('button', { name: 'Send message' }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    fireEvent.change(composer(), { target: { value: 'hello' } });
    expect(send().disabled).toBe(false);
    fireEvent.click(send());
    fireEvent.change(composer(), { target: { value: 'next' } });
    expect(send().disabled).toBe(true);
    typeAndEnter('next');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(new Response(JSON.stringify({ success: true, data: { reply: 'done' } }), { status: 200 }));
    });
    await screen.findByText('done');
    expect(send().disabled).toBe(false);
  });

  it('renders replies as plain text, never HTML', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ success: true, data: { reply: '<img src=x onerror="alert(1)"><b>bold</b>' } }), { status: 200 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    await screen.findByText('<img src=x onerror="alert(1)"><b>bold</b>');
    const panel = screen.getByRole('complementary');
    expect(panel.querySelector('img')).toBeNull();
    expect(panel.querySelector('b')).toBeNull();
  });

  it('shows the server error text in an alert', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ success: false, error: 'Too many messages. Try again shortly.' }), { status: 429 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    expect((await screen.findByRole('alert')).textContent).toContain('Too many messages. Try again shortly.');
  });

  it('links an AI Providers admin to the settings section when no provider is assigned', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({
      success: false, code: 'ai_not_configured', canConfigure: true,
      error: 'No AI provider is assigned to the FleetOps tab. Set one in Settings → AI Providers.',
    }), { status: 503 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No AI provider is assigned to the FleetOps tab.');
    const link = within(alert).getByRole('link', { name: /AI Providers settings/ });
    expect(link.getAttribute('href')).toBe('/settings?section=ai-providers');
  });

  it('shows no settings link to users who cannot configure AI providers', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({
      success: false, code: 'ai_not_configured', canConfigure: false,
      error: "The FleetOps assistant isn't set up yet. Please ask an administrator.",
    }), { status: 503 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Please ask an administrator.');
    expect(within(alert).queryByRole('link')).toBeNull();
  });

  it('ignores canConfigure on errors other than ai_not_configured', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({
      success: false, canConfigure: true, error: 'Too many messages. Try again shortly.',
    }), { status: 429 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    expect(within(await screen.findByRole('alert')).queryByRole('link')).toBeNull();
  });

  it('drops the settings link once a later send succeeds', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({
      success: false, code: 'ai_not_configured', canConfigure: true, error: 'No AI provider is assigned to the FleetOps tab. Set one in Settings → AI Providers.',
    }), { status: 503 }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    await screen.findByRole('alert');
    typeAndEnter('again');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.queryByRole('link', { name: /AI Providers settings/ })).toBeNull();
  });
});

describe('separate histories per tab', () => {
  it('keeps each tab\'s conversation, endpoint and storage key apart', async () => {
    renderPanel();
    openPanel();
    typeAndEnter('fleet question');
    await screen.findByText('/api/chat answered: fleet question');

    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.queryByText('fleet question')).toBeNull();
    typeAndEnter('draft an email');
    await screen.findByText('/api/ai/general answered: draft an email');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/chat', '/api/ai/general']);
    // General history is not sent to the FleetOps endpoint and vice versa.
    const generalBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(generalBody.messages).toEqual([{ role: 'user', content: 'draft an email' }]);

    fireEvent.click(screen.getByRole('tab', { name: 'FleetOps' }));
    expect(screen.getByText('fleet question')).toBeTruthy();
    expect(screen.queryByText('draft an email')).toBeNull();

    expect(JSON.parse(localStorage.getItem(FLEET_KEY) ?? '[]')).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem(GENERAL_KEY) ?? '[]')).toHaveLength(2);
  });

  it('restores each tab\'s history from its per-user key', () => {
    expect(FLEET_KEY).toBe('fleetops:chat-history:fleetops:v2:101');
    expect(GENERAL_KEY).toBe('fleetops:chat-history:general:v2:101');
    localStorage.setItem(FLEET_KEY, JSON.stringify([{ role: 'user', content: 'old fleet q' }]));
    localStorage.setItem(GENERAL_KEY, JSON.stringify([{ id: 'g1', role: 'assistant', content: 'old general a' }]));
    renderPanel();
    openPanel();
    expect(screen.getByText('old fleet q')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByText('old general a')).toBeTruthy();
  });

  it('ignores malformed stored history', () => {
    localStorage.setItem(FLEET_KEY, '{"not":"an array"}');
    localStorage.setItem(GENERAL_KEY, JSON.stringify([{ role: 'system', content: 'x' }, { role: 'user', content: 42 }]));
    renderPanel();
    openPanel();
    expect(screen.getByRole('heading', { name: 'Hi Mohd, how can I help?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByRole('heading', { name: 'Hi Mohd, how can I help?' })).toBeTruthy();
  });

  it('Clear empties only the active tab', async () => {
    renderPanel();
    openPanel();
    typeAndEnter('fleet question');
    await screen.findByText('/api/chat answered: fleet question');
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    typeAndEnter('general question');
    await screen.findByText('/api/ai/general answered: general question');

    fireEvent.click(screen.getByRole('button', { name: 'Clear General conversation' }));
    await waitFor(() => expect(screen.queryByText('general question')).toBeNull());
    expect(JSON.parse(localStorage.getItem(GENERAL_KEY) ?? '[]')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'FleetOps' }));
    expect(screen.getByText('fleet question')).toBeTruthy();
  });

  it('Clear is disabled while the active tab is empty', () => {
    renderPanel();
    openPanel();
    expect((screen.getByRole('button', { name: 'Clear FleetOps conversation' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('per-user history (H1)', () => {
  it('user B never sees user A\'s history and A\'s keys are removed for B', async () => {
    const a = renderPanel('Alice Tan', USER_A);
    openPanel();
    typeAndEnter('alice secret question');
    await screen.findByText('/api/chat answered: alice secret question');
    a.unmount();
    expect(localStorage.getItem(historyKey('fleetops', USER_A))).not.toBeNull();

    renderPanel('Bob Lim', USER_B);
    expect(screen.queryByText('alice secret question')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hi Bob, how can I help?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.queryByText(/alice/)).toBeNull();
    // Another user's history does not linger in this browser's storage.
    expect(localStorage.getItem(historyKey('fleetops', USER_A))).toBeNull();
  });

  it('deletes the legacy unscoped history keys instead of migrating them', () => {
    for (const key of LEGACY_HISTORY_KEYS) localStorage.setItem(key, JSON.stringify([{ role: 'user', content: 'legacy unscoped q' }]));
    expect(LEGACY_HISTORY_KEYS).toEqual(['fleetops:chat-history:v1', 'fleetops:chat-history:general:v1']);
    renderPanel();
    openPanel();
    expect(screen.queryByText('legacy unscoped q')).toBeNull();
    for (const key of LEGACY_HISTORY_KEYS) expect(localStorage.getItem(key)).toBeNull();
  });

  it('clearAssistantStorage removes every history key and the open/tab keys, nothing else', () => {
    localStorage.setItem(historyKey('fleetops', USER_A), '[]');
    localStorage.setItem(historyKey('general', USER_B), '[]');
    localStorage.setItem('fleetops:chat-history:v1', '[]');
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
    localStorage.setItem(ASSISTANT_TAB_KEY, 'general');
    localStorage.setItem('fleetops:theme-mode', 'dark');
    clearAssistantStorage();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('fleetops:theme-mode')).toBe('dark');
  });

  it('clearAssistantStorage never throws when storage is blocked', () => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new Error('denied'); } });
    expect(() => clearAssistantStorage()).not.toThrow();
    installLocalStorageStub();
  });
});

describe('General tab sensitive-data notice (M1)', () => {
  const NOTICE = "Sent to an external AI service. Don't paste customer, staff or vehicle details, passwords or confidential documents.";

  it('shows a persistent notice above the composer hint on General only', async () => {
    renderPanel();
    openPanel();
    expect(screen.queryByText(NOTICE)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    const notice = screen.getByText(NOTICE);
    expect(composer().getAttribute('aria-describedby')).toBe(notice.id);
    const hint = screen.getByText('Enter to send · Shift+Enter for a new line');
    expect(notice.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Still there once the conversation has started.
    typeAndEnter('hello');
    await screen.findByText('/api/ai/general answered: hello');
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  it('suggests a reminder template rather than a customer-specific draft', () => {
    expect(GENERAL.suggestions).toEqual([
      'Draft a polite overdue-return reminder template',
      'Summarise this text into three bullet points',
      'Explain what a vehicle replacement agreement usually covers',
    ]);
    expect(GENERAL.notice).toBeTruthy();
    expect(FLEETOPS.notice).toBeUndefined();
  });
});

describe('request caps (M2)', () => {
  it('a long restored FleetOps history is trimmed to the server caps before sending', async () => {
    const long = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, role: i % 2 === 0 ? 'user' : 'assistant', content: 'y'.repeat(3000) }));
    localStorage.setItem(FLEET_KEY, JSON.stringify(long));
    renderPanel();
    openPanel();
    typeAndEnter('next question');
    await screen.findByText('/api/chat answered: next question');
    const body = String(fetchMock.mock.calls[0][1]?.body);
    const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] };
    expect(messages.length).toBeLessThanOrEqual(20);
    expect(messages[0].role).toBe('user');
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'next question' });
    expect(messages.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(24_000);
    expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(64 * 1024);
  });
});

describe('pending reply indicator (L1)', () => {
  it('uses visually hidden text inside the log, not a nested status region', async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    renderPanel();
    openPanel();
    typeAndEnter('hi');
    const log = screen.getByRole('log');
    expect(within(log).queryByRole('status')).toBeNull();
    const pending = within(log).getByText('Assistant is replying');
    expect(pending.className).toContain('sr-only');
    await act(async () => {
      release(new Response(JSON.stringify({ success: true, data: { reply: 'done' } }), { status: 200 }));
    });
    await screen.findByText('done');
    expect(within(log).queryByText('Assistant is replying')).toBeNull();
  });
});
