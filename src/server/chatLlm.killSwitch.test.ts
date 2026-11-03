import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* The LLM layer must offer the model only availableChatTools(), so the
 * FLEETOPS_ASSISTANT_SQL_TOOL kill switch actually removes the SQL tools. */

const h = vi.hoisted(() => {
  const fast = { name: 'get_fleet_summary', description: 'synthetic', input_schema: { type: 'object' as const, properties: {} } };
  const sqlTool = { name: 'query_database', description: 'synthetic', input_schema: { type: 'object' as const, properties: {} } };
  const anthropicCreate = vi.fn(async () => ({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'ok' }],
    usage: { input_tokens: 1, output_tokens: 1 },
  }));
  const openaiCreate = vi.fn(async () => ({
    choices: [{ message: { role: 'assistant', content: 'ok' } }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  }));
  return { fast, sqlTool, available: { fn: (): unknown[] => [fast, sqlTool] }, anthropicCreate, openaiCreate };
});

vi.mock('@/server/chatTools', () => ({
  CHAT_TOOLS: [h.fast, h.sqlTool],
  availableChatTools: () => h.available.fn(),
  runChatTool: vi.fn(async () => '{}'),
}));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: h.anthropicCreate };
  },
}));
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: h.openaiCreate } };
  },
}));

import { runAssistantChat } from './chatLlm';

const ARGS = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }] };

beforeEach(() => {
  h.anthropicCreate.mockClear();
  h.openaiCreate.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  h.available.fn = () => [h.fast, h.sqlTool];
});

describe('runAssistantChat honours the SQL kill switch', () => {
  it('Anthropic requests offer only availableChatTools()', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-synthetic');
    h.available.fn = () => [h.fast];
    await runAssistantChat(ARGS);
    const call = h.anthropicCreate.mock.calls[0] as unknown as [{ tools: { name: string }[] }];
    expect(call[0].tools.map((t) => t.name)).toEqual(['get_fleet_summary']);
  });

  it('OpenAI requests offer only availableChatTools()', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-synthetic');
    h.available.fn = () => [h.fast];
    await runAssistantChat(ARGS);
    const call = h.openaiCreate.mock.calls[0] as unknown as [{ tools: { function: { name: string } }[] }];
    expect(call[0].tools.map((t) => t.function.name)).toEqual(['get_fleet_summary']);
  });

  it('offers the SQL tools when the switch is on', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-synthetic');
    await runAssistantChat(ARGS);
    const call = h.anthropicCreate.mock.calls[0] as unknown as [{ tools: { name: string }[] }];
    expect(call[0].tools.map((t) => t.name)).toEqual(['get_fleet_summary', 'query_database']);
  });
});
