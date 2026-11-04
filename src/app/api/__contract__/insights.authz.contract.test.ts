import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the reporting / insight API surface — analytics,
 * utilization, the AI routes, chat, exports, customers and the audit log. The
 * four /api/dashboards routes were retired on 2026-09-04 along with the
 * `management` export type; /management-dashboard replaces them.
 *
 * Three of these (ai/anomalies, ai/forecast, ai/maintenance) previously ran with
 * no authentication at all while querying Maximo, and their catch-all returned an
 * empty payload with 200 — so these cases also pin that an auth failure now
 * surfaces as 401/403 rather than "no results".
 *
 * The accessControl helpers are wired to one mock handed to the harness as its
 * `requireRole` handle; `audit` keeps a real `requireRole(['super_admin'])`
 * against the same mock.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }

  const makeRequest = () => {
    const ctx: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
      input: vi.fn(() => ctx),
      query: vi.fn(async () => ({ recordset: [{ total: 0, count: 0 }], rowsAffected: [0] })),
    };
    return ctx;
  };
  const makePool = () => ({ request: vi.fn(makeRequest) });

  const sqlType = (name: string) => Object.assign(() => name, {});
  const sqlMock = {
    NVarChar: sqlType('NVarChar'),
    VarChar: sqlType('VarChar'),
    Decimal: sqlType('Decimal'),
    Int: 'Int',
    DateTime2: 'DateTime2',
    Date: 'Date',
    MAX: 'MAX',
  };

  /** Prisma stand-in: every delegate resolves to an empty result set. */
  const prisma: unknown = new Proxy({}, {
    get: () => new Proxy({}, {
      get: (_t, op) =>
        vi.fn(async () => (op === 'findMany' ? [] : op === 'count' ? 0 : null)),
    }),
  });

  return {
    AuthError,
    makePool,
    sqlMock,
    prisma,
    getUserFromRequest: vi.fn(),
    /** Stands in for the accessControl helpers plus `requireRole`. */
    gate: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.gate,
  AuthError: m.AuthError,
}));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.gate,
  requireModuleCreate: m.gate,
  requireModuleAction: m.gate,
}));
vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => m.makePool()),
  getReadPool: vi.fn(async () => m.makePool()),
  sql: m.sqlMock,
}));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: vi.fn(async () => m.makePool()) }));
vi.mock('@/server/db', () => ({ db: m.prisma, getDb: () => m.prisma }));
vi.mock('@/server/utilization', () => ({ buildUtilizationReport: vi.fn(async () => ({ rows: [] })) }));
vi.mock('@/lib/fleet-stats', () => ({ fetchGbcrFleetSummary: vi.fn(async () => ({})) }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/server/chatTools', () => ({
  CHAT_TOOLS: [],
  availableChatTools: () => [],
  assistantSqlToolEnabled: () => true,
  runChatTool: vi.fn(async () => ({})),
}));
// Authenticated pass-cases would otherwise call the live LLM (Anthropic or
// OpenAI fallback) and time out / spend tokens when a key is in local env.
vi.mock('@/server/ai/providerResolver', () => ({
  resolveAiTarget: vi.fn(async () => ({ kind: 'ok', target: { source: 'env', providerName: 'stub' } })),
}));
vi.mock('@/server/chatLlm', () => ({
  AiProviderCallError: class AiProviderCallError extends Error {},
  configuredChatProvider: vi.fn(() => 'openai'),
  runAssistantChat: vi.fn(async () => ({
    reply: 'ok',
    usage: { input_tokens: 1, output_tokens: 1 },
  })),
  runGeneralChat: vi.fn(async () => ({
    reply: 'ok',
    usage: { input_tokens: 1, output_tokens: 1 },
  })),
  streamInsightDeltas: vi.fn(async function* () {
    yield 'ok';
  }),
}));
// Management Dashboard loaders fan out to ~30 crew; the contract only pins the
// gate, so the four bands resolve to empty payloads here.
vi.mock('@/server/managementDashboard/jobs', () => ({ loadDailyJobs: vi.fn(async () => ({ buckets: [], jobsByBucket: {} })) }));
vi.mock('@/server/managementDashboard/cce', () => ({ loadCce: vi.fn(async () => ({ manpower: [], leaderboard: [] })) }));
vi.mock('@/server/managementDashboard/crew', () => ({ loadCrew: vi.fn(async () => ({ leaderboard: [], completionTrend: [] })) }));
vi.mock('@/server/managementDashboard/incentives', () => ({ loadIncentives: vi.fn(async () => ({ crew: [], trend: [] })) }));
vi.mock('xlsx', () => ({
  utils: {
    book_new: vi.fn(() => ({})),
    json_to_sheet: vi.fn(() => ({})),
    aoa_to_sheet: vi.fn(() => ({})),
    book_append_sheet: vi.fn(),
  },
  write: vi.fn(() => Buffer.from('')),
}));

import { GET as analyticsGet } from '../analytics/route';
import { GET as utilizationGet } from '../utilization/route';
import { GET as utilizationTrendGet } from '../utilization/trend/route';
import { GET as aiAnomalies } from '../ai/anomalies/route';
import { GET as aiForecast } from '../ai/forecast/route';
import { GET as aiMaintenance } from '../ai/maintenance/route';
import { POST as aiChat } from '../ai/chat/route';
import { POST as chatPost } from '../chat/route';
import { POST as aiGeneralPost } from '../ai/general/route';
import { GET as auditGet } from '../audit/route';
import { GET as customersGet } from '../customers/route';
import { GET as agreementsGet } from '../customers/[code]/agreements/route';
import { GET as exportGet } from '../export/[type]/route';
import { GET as mgmtJobsGet } from '../management-dashboard/jobs/route';
import { GET as mgmtCceGet } from '../management-dashboard/cce/route';
import { GET as mgmtCrewGet } from '../management-dashboard/crew/route';
import { GET as mgmtIncentivesGet } from '../management-dashboard/incentives/route';
import { GET as reportsGet } from '../reports/route';
import { GET as reportDownloadGet } from '../reports/[key]/download/route';
import { GET as reportDataGet } from '../reports/[key]/data/route';

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.gate,
  AuthError: m.AuthError,
};

const chatBody = { messages: [{ role: 'user', content: 'hello' }] };

const cases: RouteCase[] = [
  { method: 'GET', path: '/api/analytics', handler: analyticsGet, gate: 'role' },
  { method: 'GET', path: '/api/utilization', handler: utilizationGet, gate: 'role' },
  { method: 'GET', path: '/api/utilization/trend', handler: utilizationTrendGet, gate: 'role' },

  // Previously unauthenticated Maximo readers.
  { method: 'GET', path: '/api/ai/anomalies', handler: aiAnomalies, gate: 'role' },
  { method: 'GET', path: '/api/ai/forecast', handler: aiForecast, gate: 'role' },
  { method: 'GET', path: '/api/ai/maintenance', handler: aiMaintenance, gate: 'role' },
  { method: 'POST', path: '/api/ai/chat', handler: aiChat, gate: 'role', body: chatBody },
  // Global dashboard assistant — login-only by design (see route comment).
  { method: 'POST', path: '/api/chat', handler: chatPost, gate: 'auth', body: chatBody },
  // Assistant General tab — login-only like /api/chat; no tools, no FleetOps data.
  { method: 'POST', path: '/api/ai/general', handler: aiGeneralPost, gate: 'auth', body: chatBody },

  { method: 'GET', path: '/api/audit', handler: auditGet, gate: 'role' },
  { method: 'GET', path: '/api/customers', handler: customersGet, gate: 'role' },
  { method: 'GET', path: '/api/customers/[code]/agreements', handler: agreementsGet as unknown as RouteHandler, gate: 'role', params: { code: 'C1' } },

  // Management Dashboard — one catalog module per tab, plus one of its exports.
  { method: 'GET', path: '/api/management-dashboard/jobs', handler: mgmtJobsGet, gate: 'role', query: { month: '2026-08' } },
  { method: 'GET', path: '/api/management-dashboard/cce', handler: mgmtCceGet, gate: 'role', query: { month: '2026-08' } },
  { method: 'GET', path: '/api/management-dashboard/crew', handler: mgmtCrewGet, gate: 'role', query: { month: '2026-08' } },
  { method: 'GET', path: '/api/management-dashboard/incentives', handler: mgmtIncentivesGet, gate: 'role', query: { month: '2026-08' } },
  { method: 'GET', path: '/api/export/mgmt-dash-jobs', handler: exportGet as unknown as RouteHandler, gate: 'role', params: { type: 'mgmt-dash-jobs' }, query: { month: '2026-08' } },

  // One export per distinct owning module family.
  { method: 'GET', path: '/api/export/fleet', handler: exportGet as unknown as RouteHandler, gate: 'role', params: { type: 'fleet' } },
  { method: 'GET', path: '/api/export/incentives', handler: exportGet as unknown as RouteHandler, gate: 'role', params: { type: 'incentives' } },
  { method: 'GET', path: '/api/export/vouchers', handler: exportGet as unknown as RouteHandler, gate: 'role', params: { type: 'vouchers' } },
  { method: 'GET', path: '/api/export/command-center', handler: exportGet as unknown as RouteHandler, gate: 'role', params: { type: 'command-center' } },

  // Reports — registry read and one workbook download per group.
  { method: 'GET', path: '/api/reports', handler: reportsGet, gate: 'role' },
  {
    method: 'GET', path: '/api/reports/total-jobs-created/download',
    handler: reportDownloadGet as unknown as RouteHandler, gate: 'role',
    params: { key: 'total-jobs-created' }, query: { from: '2026-07-01', to: '2026-07-31' },
  },
  {
    method: 'GET', path: '/api/reports/failure-reasons/download',
    handler: reportDownloadGet as unknown as RouteHandler, gate: 'role',
    params: { key: 'failure-reasons' }, query: { from: '2026-07-01', to: '2026-07-31' },
  },
  // Dashboard payload — same registry build as the download, one gate per group.
  {
    method: 'GET', path: '/api/reports/total-jobs-created/data',
    handler: reportDataGet as unknown as RouteHandler, gate: 'role',
    params: { key: 'total-jobs-created' }, query: { from: '2026-07-01', to: '2026-07-31' },
  },
  {
    method: 'GET', path: '/api/reports/failure-reasons/data',
    handler: reportDataGet as unknown as RouteHandler, gate: 'role',
    params: { key: 'failure-reasons' }, query: { from: '2026-07-01', to: '2026-07-31' },
  },
];

runAuthContract('authz contract — analytics, AI and exports', handles, cases);
