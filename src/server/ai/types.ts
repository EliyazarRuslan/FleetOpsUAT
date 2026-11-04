/**
 * Shared types for admin-managed AI providers (Settings → AI Providers).
 * Server-only: AiTarget carries a plaintext key and must never be serialised
 * to the browser.
 */

export const AI_PROVIDER_TYPES = ['openai', 'anthropic', 'openai_compatible'] as const;
export type AiProviderType = (typeof AI_PROVIDER_TYPES)[number];

/** Display order in Settings → AI Providers: the two assistant tabs, then AI Insights. */
export const AI_USAGES = ['ops_assistant', 'general_chat', 'insights_chat'] as const;
export type AiUsage = (typeof AI_USAGES)[number];

export const USAGE_META: Record<AiUsage, { label: string; requiresTools: boolean }> = {
  ops_assistant: { label: 'Operations Assistant', requiresTools: true },
  // Assistant "General" tab: plain conversation, no tools and no FleetOps data.
  general_chat: { label: 'General chat', requiresTools: false },
  insights_chat: { label: 'AI Insights chat', requiresTools: false },
};

export type TokenParam = 'max_tokens' | 'max_completion_tokens';
export type ToolReasoningEffort = 'none' | null;

/** A resolved provider for one call. Never serialised to the browser. */
export interface AiTarget {
  source: 'admin' | 'env';
  /** null for env targets. */
  providerId: string | null;
  providerName: string;
  type: AiProviderType;
  /** Normalised base URL. */
  endpoint: string;
  model: string;
  displayAlias: string | null;
  /** Plaintext only inside the call path. */
  apiKey: string;
  supportsTools: boolean;
  supportsStreaming: boolean;
  tokenParam: TokenParam;
  toolReasoningEffort: ToolReasoningEffort;
}

export const DEFAULT_ENDPOINT: Record<AiProviderType, string | null> = {
  openai: 'https://api.openai.com/v1',
  // The Anthropic SDK appends /v1/messages.
  anthropic: 'https://api.anthropic.com',
  // Required, e.g. https://gbai.goldbell.com.sg/api
  openai_compatible: null,
};
