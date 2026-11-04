/* Client copies of the AI provider view shapes (src/server/ai/providerViews.ts).
 * No server imports: these never contain key material. */

export type AiProviderType = 'openai' | 'anthropic' | 'openai_compatible';
export type AiUsage = 'ops_assistant' | 'general_chat' | 'insights_chat';
export type TokenParam = 'max_tokens' | 'max_completion_tokens';

export interface AiProviderView {
  id: string;
  name: string;
  type: AiProviderType;
  endpoint: string;
  endpointHost: string;
  modelId: string;
  displayAlias: string | null;
  keyHint: string;
  keyNeedsRotation: boolean;
  supportsTools: boolean;
  supportsStreaming: boolean;
  tokenParam: TokenParam;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  lastTestLatencyMs: number | null;
  updatedAt: string;
  updatedBy: string | null;
  rowVersion: string;
  usedBy: AiUsage[];
}

export interface AiUsageView {
  usage: AiUsage;
  label: string;
  requiresTools: boolean;
  source: 'admin' | 'env' | 'none';
  providerId: string | null;
  providerName: string | null;
  model: string | null;
  problem: string | null;
}

export interface AiProvidersAdminView {
  secretsKeyConfigured: boolean;
  currentKid: string | null;
  allowedHosts: string[];
  providers: AiProviderView[];
  usages: AiUsageView[];
}

export interface ProbeResultView {
  ok: boolean;
  supportsTools: boolean;
  supportsStreaming: boolean;
  tokenParam: TokenParam;
  latencyMs: number;
  message: string;
}

export const PROVIDER_TYPE_OPTIONS: { value: AiProviderType; label: string }[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai_compatible', label: 'OpenAI-compatible (e.g. Goldbell AI)' },
];

export const PROVIDER_TYPE_LABEL: Record<AiProviderType, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openai_compatible: 'OpenAI-compatible',
};

/** Mirrors DEFAULT_ENDPOINT on the server (placeholder text only). */
export const DEFAULT_ENDPOINT_HINT: Record<AiProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  openai_compatible: 'https://gbai.goldbell.com.sg/api',
};

/** Row titles and "Used by" chips, named after where users meet each chat (CRM parity). */
export const USAGE_TITLE: Record<AiUsage, string> = {
  ops_assistant: 'FleetOps tab',
  general_chat: 'General tab',
  insights_chat: 'AI Insights',
};

export const USAGE_CAPTION: Record<AiUsage, string> = {
  ops_assistant: 'Answers from FleetOps data. Needs tool calling.',
  general_chat: 'Writing, summaries and general questions. No FleetOps data.',
  insights_chat: '/ai → Chat tab',
};
