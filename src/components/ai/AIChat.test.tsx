// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AIChat from './AIChat';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function send(text = 'hello') {
  fireEvent.change(screen.getByRole('textbox', { name: 'Ask about your fleet' }), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}

const notConfigured = (canConfigure: boolean, error: string) =>
  new Response(JSON.stringify({ success: false, code: 'ai_not_configured', canConfigure, error }), { status: 503 });

describe('AIChat "no AI provider" reply', () => {
  it('links AI Providers admins to the settings section', async () => {
    fetchMock.mockResolvedValueOnce(notConfigured(true, 'No AI provider is assigned to AI Insights chat. Set one in Settings → AI Providers.'));
    render(<AIChat />);
    send();
    await screen.findByText('No AI provider is assigned to AI Insights chat. Set one in Settings → AI Providers.');
    const link = screen.getByRole('link', { name: /AI Providers settings/ });
    expect(link.getAttribute('href')).toBe('/settings?section=ai-providers');
  });

  it('shows no link to users who cannot configure AI providers', async () => {
    fetchMock.mockResolvedValueOnce(notConfigured(false, "AI Insights chat isn't set up yet. Please ask an administrator."));
    render(<AIChat />);
    send();
    await screen.findByText("AI Insights chat isn't set up yet. Please ask an administrator.");
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows no link for other server errors', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, canConfigure: true, error: 'Rate limit exceeded' }), { status: 429 }));
    render(<AIChat />);
    send();
    await screen.findByText('Rate limit exceeded');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
