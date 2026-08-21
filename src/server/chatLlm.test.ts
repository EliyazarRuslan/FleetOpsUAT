import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuredChatProvider } from './chatLlm';

describe('configuredChatProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prefers Anthropic when that key is set', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-test');
    expect(configuredChatProvider()).toBe('anthropic');
  });

  it('falls back to OpenAI when Anthropic is missing', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-test');
    expect(configuredChatProvider()).toBe('openai');
  });

  it('returns null when neither key is set', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '  ');
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(configuredChatProvider()).toBeNull();
  });
});
