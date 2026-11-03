import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return { AuthError, requirePrincipalAction: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));

import { AI_NOT_CONFIGURED_CODE, aiNotConfiguredMessage, aiNotConfiguredResponse, type AiChatSurface } from './notConfigured';
import { canConfigureAiProviders } from './aiProvidersAccess';

const USER = { userId: 9, email: 'x@example.com', role: 'driver' as const, branchId: null };
const SURFACES: AiChatSurface[] = ['fleetops', 'general', 'insights'];

// Env var names (ANTHROPIC_API_KEY, FLEETOPS_AI_ALLOWED_HOSTS…), URLs and host names.
const LEAKS = /[A-Z][A-Z0-9]*_[A-Z0-9_]+|https?:\/\/|\b[a-z0-9-]+\.(?:com|net|io|ai|sg|local)\b|localhost/;

beforeEach(() => vi.clearAllMocks());

describe('aiNotConfiguredMessage', () => {
  it.each([
    ['fleetops', 'No AI provider is assigned to the FleetOps tab. Set one in Settings → AI Providers.'],
    ['general', 'No AI provider is assigned to the General tab. Set one in Settings → AI Providers.'],
    ['insights', 'No AI provider is assigned to AI Insights chat. Set one in Settings → AI Providers.'],
  ] as const)('names the %s surface for admins and points to Settings → AI Providers', (surface, expected) => {
    expect(aiNotConfiguredMessage(surface, true)).toBe(expected);
  });

  it.each([
    ['fleetops', "The FleetOps assistant isn't set up yet. Please ask an administrator."],
    ['general', "The General assistant isn't set up yet. Please ask an administrator."],
    ['insights', "AI Insights chat isn't set up yet. Please ask an administrator."],
  ] as const)('tells non-admins on %s to ask an administrator, with no settings path', (surface, expected) => {
    const text = aiNotConfiguredMessage(surface, false);
    expect(text).toBe(expected);
    expect(text).not.toContain('Settings');
  });

  it.each(SURFACES.flatMap((s) => [[s, true], [s, false]] as const))('never mentions env vars or hosts (%s, admin=%s)', (surface, admin) => {
    expect(aiNotConfiguredMessage(surface, admin)).not.toMatch(LEAKS);
  });
});

describe('canConfigureAiProviders', () => {
  it('uses the AI Providers admin gate (settings:ai-providers, super_admin legacy)', async () => {
    m.requirePrincipalAction.mockResolvedValue(USER);
    await expect(canConfigureAiProviders(USER)).resolves.toBe(true);
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(USER, 'settings', 'ai-providers', { legacyRoles: ['super_admin'] });
  });

  it('is false when the gate denies', async () => {
    m.requirePrincipalAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    await expect(canConfigureAiProviders(USER)).resolves.toBe(false);
  });

  it('is false and logs when the permission lookup fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.requirePrincipalAction.mockRejectedValue(new Error('db down'));
    await expect(canConfigureAiProviders(USER)).resolves.toBe(false);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('aiNotConfiguredResponse', () => {
  it('returns a 503 with the stable code and canConfigure', async () => {
    m.requirePrincipalAction.mockResolvedValue(USER);
    const res = await aiNotConfiguredResponse(USER, 'general');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      code: AI_NOT_CONFIGURED_CODE,
      canConfigure: true,
      error: aiNotConfiguredMessage('general', true),
    });
  });
});
