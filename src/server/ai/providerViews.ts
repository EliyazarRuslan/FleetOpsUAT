/**
 * Browser-safe view shapes for Settings → AI Providers. Built from an
 * allowlist of fields: no key, ciphertext or kid ever leaves the server.
 */
import type { ProviderListRow } from './providerRepo';
import type { ProbeResult } from './providerProbe';
import type { AiProviderType, AiUsage, TokenParam } from './types';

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

function hostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

function iso(d: Date | null | undefined): string | null {
  return d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : null;
}

export function toProviderView(
  row: ProviderListRow,
  usedBy: AiUsage[],
  currentKid: string | null,
): AiProviderView {
  return {
    id: row.id,
    name: row.name,
    type: row.provider_type,
    endpoint: row.endpoint,
    endpointHost: hostOf(row.endpoint),
    modelId: row.model_id,
    displayAlias: row.display_alias,
    keyHint: row.key_hint,
    keyNeedsRotation: currentKid !== null && row.key_kid !== currentKid,
    supportsTools: row.supports_tools,
    supportsStreaming: row.supports_streaming,
    tokenParam: row.token_param,
    lastTestedAt: iso(row.last_tested_at),
    lastTestOk: row.last_test_ok,
    lastTestMessage: row.last_test_message,
    lastTestLatencyMs: row.last_test_latency_ms,
    updatedAt: iso(row.updated_at) ?? new Date(0).toISOString(),
    updatedBy: row.updated_by,
    rowVersion: Buffer.isBuffer(row.row_ver) ? row.row_ver.toString('base64') : '',
    usedBy,
  };
}

export function toProbeView(p: ProbeResult): ProbeResultView {
  return {
    ok: p.ok,
    supportsTools: p.supportsTools,
    supportsStreaming: p.supportsStreaming,
    tokenParam: p.tokenParam,
    latencyMs: p.latencyMs,
    message: p.message,
  };
}
