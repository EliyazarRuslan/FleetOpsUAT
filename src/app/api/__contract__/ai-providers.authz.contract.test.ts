import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for Settings → AI Providers. Every handler gates on
 * requireModuleAction('settings', 'ai-providers') (sensitive; super_admin
 * legacy fallback), wired here to the harness's `requireRole` handle. The
 * admin service is stubbed so admitted callers never reach a DB or provider.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const ok = <T>(data: T) => vi.fn(async () => ({ status: 200 as const, data }));
  return {
    AuthError,
    gate: vi.fn(),
    admin: {
      getAdminView: vi.fn(async () => ({ secretsKeyConfigured: false, currentKid: null, allowedHosts: [], providers: [], usages: [] })),
      createProvider: ok({}),
      updateProviderById: ok({}),
      deleteProvider: ok({ id: 'x' }),
      retestProvider: ok({}),
      assignUsage: ok({}),
    },
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError, getUserFromRequest: vi.fn(), requireRole: m.gate }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.gate }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/server/ai/providerAdmin', () => m.admin);

import { GET as listGet, POST as createPost } from '../settings/ai-providers/route';
import { PUT as providerPut, DELETE as providerDelete } from '../settings/ai-providers/[id]/route';
import { POST as testPost } from '../settings/ai-providers/[id]/test/route';
import { PUT as assignPut } from '../settings/ai-provider-assignments/[usage]/route';

const ID = '4a3b2c1d-0e9f-4a8b-9c7d-6e5f4a3b2c1d';
const providerBody = { name: 'Synthetic', type: 'openai', apiKey: 'sk-synthetic-000000000000', modelId: 'gpt-test' };

const handles = { requireRole: m.gate, AuthError: m.AuthError };

const cases: RouteCase[] = [
  { method: 'GET', path: '/api/settings/ai-providers', handler: listGet, gate: 'role' },
  { method: 'POST', path: '/api/settings/ai-providers', handler: createPost, gate: 'role', body: providerBody },
  { method: 'PUT', path: `/api/settings/ai-providers/${ID}`, handler: providerPut as unknown as RouteHandler, gate: 'role', params: { id: ID }, body: { ...providerBody, expectedRowVersion: 'AAAAAAAAAAE=' } },
  { method: 'DELETE', path: `/api/settings/ai-providers/${ID}`, handler: providerDelete as unknown as RouteHandler, gate: 'role', params: { id: ID } },
  { method: 'POST', path: `/api/settings/ai-providers/${ID}/test`, handler: testPost as unknown as RouteHandler, gate: 'role', params: { id: ID } },
  { method: 'PUT', path: '/api/settings/ai-provider-assignments/ops_assistant', handler: assignPut as unknown as RouteHandler, gate: 'role', params: { usage: 'ops_assistant' }, body: { providerId: null } },
];

runAuthContract('authz contract — AI providers', handles, cases);
