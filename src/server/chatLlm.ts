import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { availableChatTools, runChatTool } from '@/server/chatTools';

const ANTHROPIC_MODEL = 'claude-sonnet-5';
const OPENAI_MODEL = 'gpt-4o-mini';
const MAX_TOOL_ROUNDS = 8;

export type ChatLlmProvider = 'anthropic' | 'openai';

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;

/**
 * Dynamic lookup (`process.env[name]`) so Next does not inline the build-time
 * value. `process.env.OPENAI_API_KEY` was baked as "" from the last production
 * build, which is why adding a key and restarting still returned 503.
 */
function llmKey(name: 'ANTHROPIC_API_KEY' | 'OPENAI_API_KEY'): string {
  return (process.env[name] ?? '').trim();
}

export function configuredChatProvider(): ChatLlmProvider | null {
  if (llmKey('ANTHROPIC_API_KEY')) return 'anthropic';
  if (llmKey('OPENAI_API_KEY')) return 'openai';
  return null;
}

function getAnthropic(): Anthropic {
  const apiKey = llmKey('ANTHROPIC_API_KEY');
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');
  if (!anthropicClient) anthropicClient = new Anthropic({ apiKey });
  return anthropicClient;
}

function getOpenAI(): OpenAI {
  const apiKey = llmKey('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  if (!openaiClient) openaiClient = new OpenAI({ apiKey });
  return openaiClient;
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

export async function* streamInsightDeltas(args: {
  system: string;
  turns: { role: 'user' | 'assistant'; content: string }[];
}): AsyncGenerator<string> {
  const provider = configuredChatProvider();
  if (!provider) throw new Error('NO_LLM');
  if (provider === 'openai') {
    console.info('[ai chat] ANTHROPIC_API_KEY missing; using OpenAI');
  }

  if (provider === 'anthropic') {
    const stream = getAnthropic().messages.stream({
      model: ANTHROPIC_MODEL,
      max_tokens: 1000,
      system: args.system,
      messages: args.turns,
    });
    for await (const event of stream) {
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta' &&
        event.delta.text
      ) {
        yield event.delta.text;
      }
    }
    return;
  }

  const stream = await getOpenAI().chat.completions.create({
    model: OPENAI_MODEL,
    stream: true,
    max_tokens: 1000,
    messages: [{ role: 'system', content: args.system }, ...args.turns],
  });
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content;
    if (text) yield text;
  }
}

export async function runAssistantChat(args: {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}): Promise<{ reply: string; usage: { input_tokens: number; output_tokens: number } }> {
  const provider = configuredChatProvider();
  if (!provider) throw new Error('NO_LLM');
  if (provider === 'openai') {
    console.info('[chat] ANTHROPIC_API_KEY missing; using OpenAI');
  }
  return provider === 'anthropic'
    ? runAnthropicAssistant(args)
    : runOpenAIAssistant(args);
}

async function runAnthropicAssistant(args: {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}): Promise<{ reply: string; usage: { input_tokens: number; output_tokens: number } }> {
  const client = getAnthropic();
  // Re-read per request so the FLEETOPS_ASSISTANT_SQL_TOOL kill switch applies.
  const tools = availableChatTools();
  const convo: Anthropic.MessageParam[] = args.messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  let response = await client.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1024,
    system: args.system,
    tools,
    messages: convo,
  });
  let totalIn = response.usage.input_tokens;
  let totalOut = response.usage.output_tokens;

  for (let round = 0; response.stop_reason === 'tool_use' && round < MAX_TOOL_ROUNDS; round++) {
    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
    );
    const results = await Promise.all(
      toolUses.map(async (tu) => ({
        type: 'tool_result' as const,
        tool_use_id: tu.id,
        content: await runChatTool(tu.name, (tu.input ?? {}) as Record<string, unknown>),
      })),
    );
    convo.push({ role: 'assistant', content: response.content });
    convo.push({ role: 'user', content: results });

    response = await client.messages.create({
      model: ANTHROPIC_MODEL,
      max_tokens: 1024,
      system: args.system,
      tools,
      messages: convo,
    });
    totalIn += response.usage.input_tokens;
    totalOut += response.usage.output_tokens;
  }

  const reply = response.content
    .reduce<string[]>((acc, block) => {
      if (block.type === 'text') acc.push(block.text);
      return acc;
    }, [])
    .join('\n');

  return {
    reply: reply || 'Could not produce an answer — try rephrasing.',
    usage: { input_tokens: totalIn, output_tokens: totalOut },
  };
}

async function runOpenAIAssistant(args: {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}): Promise<{ reply: string; usage: { input_tokens: number; output_tokens: number } }> {
  const client = getOpenAI();
  const tools = openaiTools();
  const convo: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: args.system },
    ...args.messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  let completion = await client.chat.completions.create({
    model: OPENAI_MODEL,
    max_tokens: 1024,
    tools,
    messages: convo,
  });
  let totalIn = completion.usage?.prompt_tokens ?? 0;
  let totalOut = completion.usage?.completion_tokens ?? 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const msg = completion.choices[0]?.message;
    const toolCalls = msg?.tool_calls ?? [];
    if (!msg || toolCalls.length === 0) {
      const reply = msg?.content?.trim() || 'Could not produce an answer — try rephrasing.';
      return { reply, usage: { input_tokens: totalIn, output_tokens: totalOut } };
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
        return {
          role: 'tool' as const,
          tool_call_id: tc.id,
          content: await runChatTool(tc.function.name, parsed),
        };
      }),
    );
    convo.push(...results);

    completion = await client.chat.completions.create({
      model: OPENAI_MODEL,
      max_tokens: 1024,
      tools,
      messages: convo,
    });
    totalIn += completion.usage?.prompt_tokens ?? 0;
    totalOut += completion.usage?.completion_tokens ?? 0;
  }

  const last = completion.choices[0]?.message?.content?.trim();
  return {
    reply: last || 'Could not produce an answer — try rephrasing.',
    usage: { input_tokens: totalIn, output_tokens: totalOut },
  };
}
