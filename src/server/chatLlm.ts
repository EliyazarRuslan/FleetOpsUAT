import type Anthropic from '@anthropic-ai/sdk';
import type OpenAI from 'openai';
import { availableChatTools, runChatTool, type ChatToolContext } from '@/server/chatTools';
import type { AuthUser } from '@/types/auth';
import type { JobDraftResult } from '@/lib/aiJobs/draftRules';
import { anthropicClient, openaiClient, tokenLimit } from '@/server/ai/providerClients';
import { inspectProviderError } from '@/server/ai/providerErrors';
import { envTarget } from '@/server/ai/providerResolver';
import { redactSecrets } from '@/server/ai/redact';
import type { AiTarget } from '@/server/ai/types';

const MAX_TOOL_ROUNDS = 8;
const STREAM_MAX_TOKENS = 1000;
/** Room for one draft_jobs call with 20 rows (plus reasoning on models that count it here). */
const TOOL_MAX_TOKENS = 4096;
const GENERAL_MAX_TOKENS = 1500;
const NO_ANSWER = 'Could not produce an answer — try rephrasing.';

export type ChatLlmProvider = 'anthropic' | 'openai';
type Turn = { role: 'user' | 'assistant'; content: string };
type Usage = { input_tokens: number; output_tokens: number };
type AssistantResult = { reply: string; usage: Usage; drafts?: JobDraftResult };
/** Who the assistant runs for — tools that act on the user's behalf (draft_jobs) need it. */
export type AssistantRunContext = { user: AuthUser };

/** A failure from the provider itself. The message names the provider and status only — never body text. */
export class AiProviderCallError extends Error {
  constructor(
    public providerName: string,
    public status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'AiProviderCallError';
  }
}

/**
 * @deprecated Env-only view kept for callers/tests of the old precedence.
 * Runtime selection goes through resolveAiTarget() (Settings → AI Providers).
 */
export function configuredChatProvider(): ChatLlmProvider | null {
  const t = envTarget('ops_assistant');
  if (!t) return null;
  return t.type === 'anthropic' ? 'anthropic' : 'openai';
}

function wrapProviderError(err: unknown, target: AiTarget): AiProviderCallError {
  if (err instanceof AiProviderCallError) return err;
  const info = inspectProviderError(err, target.apiKey);
  console.error(
    `[ai] provider "${target.providerName}" call failed:`,
    redactSecrets(err instanceof Error ? err.message : String(err), target.apiKey),
  );
  let message: string;
  // Host and env var names stay in the (redacted) log above, never in user-facing text.
  if (info.redirect) {
    message = `AI provider "${target.providerName}" cannot be used: the configured AI provider redirected the request, which is not allowed.`;
  } else if (info.egress) {
    message = `AI provider "${target.providerName}" cannot be used: the configured AI provider's endpoint is not approved.`;
  } else if (info.status !== null) {
    message = `AI provider "${target.providerName}" returned an error (HTTP ${info.status}).`;
  } else if (info.timeout) {
    message = `AI provider "${target.providerName}" did not answer in time.`;
  } else {
    message = `AI provider "${target.providerName}" could not be reached.`;
  }
  return new AiProviderCallError(target.providerName, info.status, message);
}

function openaiTools(): OpenAI.Chat.ChatCompletionTool[] {
  return availableChatTools().map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.input_schema,
    },
  }));
}

/** Request fields for an OpenAI-style tool call on this target. */
export function openaiToolRequestExtras(target: AiTarget): Record<string, unknown> {
  return {
    ...tokenLimit(target, TOOL_MAX_TOKENS),
    ...(target.toolReasoningEffort ? { reasoning_effort: target.toolReasoningEffort } : {}),
  };
}

async function* streamAnthropic(args: { system: string; turns: Turn[] }, target: AiTarget): AsyncGenerator<string> {
  const client = anthropicClient(target);
  if (!target.supportsStreaming) {
    const res = await client.messages.create({ model: target.model, max_tokens: STREAM_MAX_TOKENS, system: args.system, messages: args.turns });
    const text = res.content.reduce<string>((acc, b) => (b.type === 'text' ? acc + b.text : acc), '');
    if (text) yield text;
    return;
  }
  const stream = client.messages.stream({ model: target.model, max_tokens: STREAM_MAX_TOKENS, system: args.system, messages: args.turns });
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
      yield event.delta.text;
    }
  }
}

async function* streamOpenAi(args: { system: string; turns: Turn[] }, target: AiTarget): AsyncGenerator<string> {
  const client = openaiClient(target);
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: 'system', content: args.system }, ...args.turns];
  if (!target.supportsStreaming) {
    const res = await client.chat.completions.create({
      model: target.model,
      messages,
      ...tokenLimit(target, STREAM_MAX_TOKENS),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
    const text = res.choices[0]?.message?.content;
    if (text) yield text;
    return;
  }
  const stream = await client.chat.completions.create({
    model: target.model,
    stream: true,
    messages,
    ...tokenLimit(target, STREAM_MAX_TOKENS),
  } as OpenAI.Chat.ChatCompletionCreateParamsStreaming);
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content;
    if (text) yield text;
  }
}

/**
 * Streams the AI Insights reply. A target without streaming support gets one
 * non-stream call whose full text is yielded once (a transport mode, not a
 * provider fallback).
 */
export async function* streamInsightDeltas(
  args: { system: string; turns: Turn[] },
  target: AiTarget,
): AsyncGenerator<string> {
  const inner = target.type === 'anthropic' ? streamAnthropic(args, target) : streamOpenAi(args, target);
  try {
    for await (const text of inner) yield text;
  } catch (err) {
    throw wrapProviderError(err, target);
  }
}

export async function runAssistantChat(
  args: { system: string; messages: Turn[] },
  target: AiTarget,
  run?: AssistantRunContext,
): Promise<AssistantResult> {
  // The last successful draft_jobs result of this turn becomes the card's data.
  let drafts: JobDraftResult | undefined;
  const ctx: ChatToolContext | undefined = run ? { user: run.user, onDrafts: (r) => { drafts = r; } } : undefined;
  try {
    const out = target.type === 'anthropic'
      ? await runAnthropicAssistant(args, target, ctx)
      : await runOpenAIAssistant(args, target, ctx);
    return drafts ? { ...out, drafts } : out;
  } catch (err) {
    throw wrapProviderError(err, target);
  }
}

/**
 * Assistant "General" tab: one completion with NO tools and no FleetOps context.
 * Tools are deliberately never attached, so the model cannot reach FleetOps data.
 */
export async function runGeneralChat(
  args: { system: string; messages: Turn[] },
  target: AiTarget,
): Promise<{ reply: string; usage: Usage }> {
  try {
    if (target.type === 'anthropic') {
      const res = await anthropicClient(target).messages.create({
        model: target.model,
        max_tokens: GENERAL_MAX_TOKENS,
        system: args.system,
        messages: args.messages.map((m) => ({ role: m.role, content: m.content })),
      });
      const text = res.content.reduce<string>((acc, b) => (b.type === 'text' ? acc + b.text : acc), '').trim();
      return { reply: text || NO_ANSWER, usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens } };
    }
    const res = await openaiClient(target).chat.completions.create({
      model: target.model,
      messages: [{ role: 'system', content: args.system }, ...args.messages.map((m) => ({ role: m.role, content: m.content }))],
      ...tokenLimit(target, GENERAL_MAX_TOKENS),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
    const text = res.choices[0]?.message?.content?.trim();
    return {
      reply: text || NO_ANSWER,
      usage: { input_tokens: res.usage?.prompt_tokens ?? 0, output_tokens: res.usage?.completion_tokens ?? 0 },
    };
  } catch (err) {
    throw wrapProviderError(err, target);
  }
}

async function runAnthropicAssistant(
  args: { system: string; messages: Turn[] },
  target: AiTarget,
  ctx: ChatToolContext | undefined,
): Promise<{ reply: string; usage: Usage }> {
  const client = anthropicClient(target);
  const convo: Anthropic.MessageParam[] = args.messages.map((m) => ({ role: m.role, content: m.content }));
  const tools = availableChatTools();
  const request = () =>
    client.messages.create({ model: target.model, max_tokens: TOOL_MAX_TOKENS, system: args.system, tools, messages: convo });

  let response = await request();
  let totalIn = response.usage.input_tokens;
  let totalOut = response.usage.output_tokens;

  for (let round = 0; response.stop_reason === 'tool_use' && round < MAX_TOOL_ROUNDS; round++) {
    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const results = await Promise.all(
      toolUses.map(async (tu) => ({
        type: 'tool_result' as const,
        tool_use_id: tu.id,
        content: await runChatTool(tu.name, (tu.input ?? {}) as Record<string, unknown>, ctx),
      })),
    );
    convo.push({ role: 'assistant', content: response.content });
    convo.push({ role: 'user', content: results });

    response = await request();
    totalIn += response.usage.input_tokens;
    totalOut += response.usage.output_tokens;
  }

  const reply = response.content
    .reduce<string[]>((acc, block) => {
      if (block.type === 'text') acc.push(block.text);
      return acc;
    }, [])
    .join('\n');

  return { reply: reply || NO_ANSWER, usage: { input_tokens: totalIn, output_tokens: totalOut } };
}

async function runOpenAIAssistant(
  args: { system: string; messages: Turn[] },
  target: AiTarget,
  ctx: ChatToolContext | undefined,
): Promise<{ reply: string; usage: Usage }> {
  const client = openaiClient(target);
  const tools = openaiTools();
  const convo: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: args.system },
    ...args.messages.map((m) => ({ role: m.role, content: m.content })),
  ];
  const request = () =>
    client.chat.completions.create({
      model: target.model,
      tools,
      messages: convo,
      ...openaiToolRequestExtras(target),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);

  let completion = await request();
  let totalIn = completion.usage?.prompt_tokens ?? 0;
  let totalOut = completion.usage?.completion_tokens ?? 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const msg = completion.choices[0]?.message;
    const toolCalls = msg?.tool_calls ?? [];
    if (!msg || toolCalls.length === 0) {
      return { reply: msg?.content?.trim() || NO_ANSWER, usage: { input_tokens: totalIn, output_tokens: totalOut } };
    }

    convo.push(msg);
    const results = await Promise.all(
      toolCalls.map(async (tc) => {
        if (tc.type !== 'function') {
          return { role: 'tool' as const, tool_call_id: tc.id, content: '{"error":"unsupported tool"}' };
        }
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsed = {};
        }
        return { role: 'tool' as const, tool_call_id: tc.id, content: await runChatTool(tc.function.name, parsed, ctx) };
      }),
    );
    convo.push(...results);

    completion = await request();
    totalIn += completion.usage?.prompt_tokens ?? 0;
    totalOut += completion.usage?.completion_tokens ?? 0;
  }

  const last = completion.choices[0]?.message?.content?.trim();
  return { reply: last || NO_ANSWER, usage: { input_tokens: totalIn, output_tokens: totalOut } };
}
