/**
 * Capability probe for a provider connection ("Test and save").
 *
 * Only the constant synthetic prompts below are ever sent: no FleetOps data,
 * no system prompt and no real CHAT_TOOLS. The probe goes through the same
 * SDK clients and guarded fetch as runtime traffic, with no retries, at most
 * MAX_PROBE_CALLS requests and a 60 s budget for the whole run.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type OpenAI from 'openai';
import { anthropicClient, openaiClient, PROBE_CLIENT, tokenField, type ClientOptions } from './providerClients';
import { inspectProviderError, type ProviderErrorInfo } from './providerErrors';
import type { HostPolicy } from './hostPolicy';
import type { AiProviderType, AiTarget, TokenParam, ToolReasoningEffort } from './types';

export const PROBE_TOOL = 'fleetops_ping';
export const PROBE_PROMPTS = { tool: `Call the ${PROBE_TOOL} tool.`, plain: 'Reply with OK.' } as const;
export const MAX_PROBE_CALLS = 5;
const PROBE_BUDGET_MS = 60_000;
const TOOL_MAX_TOKENS = 1024;
const PLAIN_MAX_TOKENS = 64;
const STREAM_MAX_TOKENS = 16;
const PROBE_TOOL_DESCRIPTION = 'Connection check.';

export interface ProbeInput {
  type: AiProviderType;
  endpoint: string;
  apiKey: string;
  model: string;
}

export interface ProbeResult {
  ok: boolean;
  supportsTools: boolean;
  supportsStreaming: boolean;
  tokenParam: TokenParam;
  toolReasoningEffort: ToolReasoningEffort;
  latencyMs: number;
  /** Redacted, ≤ 300 characters. */
  message: string;
}

export interface ProbeDeps {
  fetch?: typeof fetch;
  policy?: HostPolicy;
}

type Attempt<T> = { ok: true; value: T } | { ok: false; info: ProviderErrorInfo };

const UNREACHABLE = new Set([401, 403, 404]);

class ProbeRunner {
  calls = 0;
  readonly started = Date.now();
  readonly clientOpts: ClientOptions;
  readonly target: AiTarget;

  constructor(readonly input: ProbeInput, deps: ProbeDeps) {
    this.clientOpts = {
      ...PROBE_CLIENT,
      fetch: deps.fetch,
      policy: deps.policy,
      signal: AbortSignal.timeout(PROBE_BUDGET_MS),
    };
    this.target = {
      source: 'admin',
      providerId: null,
      providerName: 'probe',
      type: input.type,
      endpoint: input.endpoint,
      model: input.model,
      displayAlias: null,
      apiKey: input.apiKey,
      supportsTools: false,
      supportsStreaming: false,
      tokenParam: 'max_tokens',
      toolReasoningEffort: null,
    };
  }

  async attempt<T>(fn: () => Promise<T>): Promise<Attempt<T>> {
    if (this.calls >= MAX_PROBE_CALLS) {
      return { ok: false, info: { status: null, param: null, message: 'Probe call budget exhausted.', egress: false, redirect: false, timeout: false } };
    }
    this.calls++;
    try {
      return { ok: true, value: await fn() };
    } catch (err) {
      return { ok: false, info: inspectProviderError(err, this.input.apiKey) };
    }
  }

  elapsed(): number {
    return Date.now() - this.started;
  }
}

function failed(runner: ProbeRunner, tokenParam: TokenParam, info: ProviderErrorInfo): ProbeResult {
  return {
    ok: false,
    supportsTools: false,
    supportsStreaming: false,
    tokenParam,
    toolReasoningEffort: null,
    latencyMs: runner.elapsed(),
    message: info.message,
  };
}

function succeeded(
  caps: { supportsTools: boolean; supportsStreaming: boolean; tokenParam: TokenParam; toolReasoningEffort: ToolReasoningEffort },
  latencyMs: number,
): ProbeResult {
  const parts = [
    `Connected in ${latencyMs} ms`,
    `tool calling ${caps.supportsTools ? 'supported' : 'not supported'}`,
    `streaming ${caps.supportsStreaming ? 'supported' : 'not supported'}`,
  ];
  if (caps.toolReasoningEffort) parts.push('tools need reasoning_effort=none');
  return { ok: true, ...caps, latencyMs, message: `${parts.join(' · ')}.` };
}

/* ------------------------------ OpenAI style ------------------------------ */

function calledPingOpenAi(c: OpenAI.Chat.ChatCompletion): boolean {
  return (c.choices?.[0]?.message?.tool_calls ?? []).some(
    (call) => call.type === 'function' && call.function?.name === PROBE_TOOL,
  );
}

function namesTokenField(info: ProviderErrorInfo, param: TokenParam): boolean {
  return info.status === 400 && (info.param === param || info.message.includes(param));
}

const otherParam = (p: TokenParam): TokenParam => (p === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens');

async function probeOpenAiStyle(runner: ProbeRunner): Promise<ProbeResult> {
  const client = openaiClient(runner.target, runner.clientOpts);
  const model = runner.input.model;
  let tokenParam: TokenParam = runner.input.type === 'openai' ? 'max_completion_tokens' : 'max_tokens';
  let swapped = false;

  const toolCall = (extra: Record<string, unknown>) =>
    runner.attempt(() =>
      client.chat.completions.create({
        model,
        ...tokenField(tokenParam, TOOL_MAX_TOKENS),
        messages: [{ role: 'user', content: PROBE_PROMPTS.tool }],
        tools: [{ type: 'function', function: { name: PROBE_TOOL, description: PROBE_TOOL_DESCRIPTION, parameters: { type: 'object', properties: {} } } }],
        tool_choice: { type: 'function', function: { name: PROBE_TOOL } },
        ...extra,
      } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming),
    );
  const plainCall = () =>
    runner.attempt(() =>
      client.chat.completions.create({
        model,
        ...tokenField(tokenParam, PLAIN_MAX_TOKENS),
        messages: [{ role: 'user', content: PROBE_PROMPTS.plain }],
      } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming),
    );

  // 1. Tool call (detects the token field on the way).
  let tool = await toolCall({});
  if (!tool.ok && namesTokenField(tool.info, tokenParam)) {
    tokenParam = otherParam(tokenParam);
    swapped = true;
    tool = await toolCall({});
  }
  let effort: ToolReasoningEffort = null;
  if (!tool.ok && tool.info.status === 400 && tool.info.param === 'reasoning_effort') {
    const retry = await toolCall({ reasoning_effort: 'none' });
    if (retry.ok) {
      tool = retry;
      effort = calledPingOpenAi(retry.value) ? 'none' : null;
    }
  }

  let supportsTools = false;
  if (tool.ok) {
    supportsTools = calledPingOpenAi(tool.value);
  } else {
    if (tool.info.status === null || UNREACHABLE.has(tool.info.status)) return failed(runner, tokenParam, tool.info);
    // 2. Tools rejected for another reason: confirm the model still chats.
    let plain = await plainCall();
    if (!plain.ok && !swapped && namesTokenField(plain.info, tokenParam)) {
      tokenParam = otherParam(tokenParam);
      swapped = true;
      plain = await plainCall();
    }
    if (!plain.ok) return failed(runner, tokenParam, plain.info);
  }
  const latencyMs = runner.elapsed();

  // 3. Streaming: read the first chunk, then abort.
  const stream = await runner.attempt(async () => {
    const s = await client.chat.completions.create({
      model,
      stream: true,
      ...tokenField(tokenParam, STREAM_MAX_TOKENS),
      messages: [{ role: 'user', content: PROBE_PROMPTS.plain }],
    } as OpenAI.Chat.ChatCompletionCreateParamsStreaming);
    for await (const chunk of s) {
      void chunk;
      return true;
    }
    return false;
  });
  const supportsStreaming = stream.ok && stream.value;
  return succeeded({ supportsTools, supportsStreaming, tokenParam, toolReasoningEffort: supportsTools ? effort : null }, latencyMs);
}

/* -------------------------------- Anthropic ------------------------------- */

async function probeAnthropic(runner: ProbeRunner): Promise<ProbeResult> {
  const client = anthropicClient(runner.target, runner.clientOpts);
  const model = runner.input.model;
  const tool = await runner.attempt(() =>
    client.messages.create({
      model,
      max_tokens: TOOL_MAX_TOKENS,
      messages: [{ role: 'user', content: PROBE_PROMPTS.tool }],
      tools: [{ name: PROBE_TOOL, description: PROBE_TOOL_DESCRIPTION, input_schema: { type: 'object', properties: {} } }],
      tool_choice: { type: 'tool', name: PROBE_TOOL },
    }),
  );

  let supportsTools = false;
  if (tool.ok) {
    supportsTools = (tool.value.content ?? []).some(
      (b: Anthropic.ContentBlock) => b.type === 'tool_use' && b.name === PROBE_TOOL,
    );
  } else {
    if (tool.info.status === null || UNREACHABLE.has(tool.info.status)) return failed(runner, 'max_tokens', tool.info);
    const plain = await runner.attempt(() =>
      client.messages.create({ model, max_tokens: PLAIN_MAX_TOKENS, messages: [{ role: 'user', content: PROBE_PROMPTS.plain }] }),
    );
    if (!plain.ok) return failed(runner, 'max_tokens', plain.info);
  }
  const latencyMs = runner.elapsed();

  const stream = await runner.attempt(async () => {
    const s = await client.messages.create({
      model,
      max_tokens: STREAM_MAX_TOKENS,
      stream: true,
      messages: [{ role: 'user', content: PROBE_PROMPTS.plain }],
    });
    for await (const event of s) {
      void event;
      return true;
    }
    return false;
  });
  const supportsStreaming = stream.ok && stream.value;
  return succeeded({ supportsTools, supportsStreaming, tokenParam: 'max_tokens', toolReasoningEffort: null }, latencyMs);
}

export async function probeProvider(input: ProbeInput, deps: ProbeDeps = {}): Promise<ProbeResult> {
  const runner = new ProbeRunner(input, deps);
  return input.type === 'anthropic' ? probeAnthropic(runner) : probeOpenAiStyle(runner);
}
