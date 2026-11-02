// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_OPEN_KEY, historyKey } from '@/components/assistant/assistantTabs';
import ChangePasswordPage from './page';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }) }));

beforeEach(() => {
  installLocalStorageStub();
  nav.push.mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('change-password sign out', () => {
  it('clears the assistant history before redirecting to login', async () => {
    localStorage.setItem(historyKey('fleetops', 3), '[{"role":"user","content":"q"}]');
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
    let storageAtRedirect = -1;
    nav.push.mockImplementation(() => { storageAtRedirect = localStorage.length; });
    render(<ChangePasswordPage />);
    fireEvent.click(screen.getByRole('button', { name: /sign out|log out/i }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(storageAtRedirect).toBe(0);
  });
});
