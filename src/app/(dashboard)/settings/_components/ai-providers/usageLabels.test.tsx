// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import UsageAssignmentsCard from './UsageAssignmentsCard';
import { ineligibleReason } from './aiProviderTones';
import ProviderList from './ProviderList';
import type { AiProviderView, AiUsageView } from './types';

vi.mock('@/components/ui/Toast', () => ({ toast: { error: vi.fn() } }));

afterEach(cleanup);

const usage = (over: Partial<AiUsageView> & Pick<AiUsageView, 'usage'>): AiUsageView => ({
  label: 'server label',
  requiresTools: false,
  source: 'env',
  providerId: null,
  providerName: 'Anthropic (environment)',
  model: null,
  problem: null,
  ...over,
});

const provider = (over: Partial<AiProviderView> = {}): AiProviderView => ({
  id: 'p1', name: 'Goldbell AI', type: 'openai_compatible', endpoint: 'https://gbai.example.com/api', endpointHost: 'gbai.example.com',
  modelId: 'm', displayAlias: null, keyHint: '…abcd', keyNeedsRotation: false, supportsTools: false, supportsStreaming: true,
  tokenParam: 'max_tokens', lastTestedAt: null, lastTestOk: true, lastTestMessage: null, lastTestLatencyMs: null,
  updatedAt: '2026-11-02T00:00:00Z', updatedBy: null, rowVersion: 'AAAAAAAAB9E=', usedBy: [],
  ...over,
});

describe('UsageAssignmentsCard labels (CRM parity)', () => {
  const usages = [
    usage({ usage: 'ops_assistant', requiresTools: true }),
    usage({ usage: 'general_chat', source: 'admin', providerId: 'p1', providerName: 'Goldbell AI' }),
    usage({ usage: 'insights_chat' }),
  ];

  it('shows FleetOps tab, General tab and AI Insights with their captions', () => {
    render(<UsageAssignmentsCard usages={usages} providers={[provider()]} assignedIds={{ general_chat: 'p1' }} pendingUsage={null} onAssign={vi.fn()} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => within(r).getByRole('heading').textContent)).toEqual(['FleetOps tab', 'General tab', 'AI Insights']);
    expect(rows[0].textContent).toContain('Answers from FleetOps data. Needs tool calling.');
    expect(rows[1].textContent).toContain('Writing, summaries and general questions. No FleetOps data.');
    expect(rows[2].textContent).toContain('/ai → Chat tab');
  });

  it('shows "Set here" for an admin assignment and "Environment default" otherwise', () => {
    render(<UsageAssignmentsCard usages={usages} providers={[provider()]} assignedIds={{ general_chat: 'p1' }} pendingUsage={null} onAssign={vi.fn()} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0].textContent).toContain('Environment default');
    expect(rows[1].textContent).toContain('Set here');
    expect(screen.getByRole('combobox', { name: 'Provider for General tab' })).toBeTruthy();
  });

  it('lets a tool-less provider serve the General tab but not the FleetOps tab', () => {
    const p = provider({ supportsTools: false });
    expect(ineligibleReason(p, usages[0])).toBe('no tool calling');
    expect(ineligibleReason(p, usages[1])).toBeNull();
  });
});

describe('ProviderList "Used by" labels', () => {
  it('names the assistant tabs and AI Insights', () => {
    render(
      <ProviderList
        providers={[provider({ usedBy: ['ops_assistant', 'general_chat', 'insights_chat'] })]}
        retestingId={null}
        canEdit
        onRetest={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('FleetOps tab');
    expect(text).toContain('General tab');
    expect(text).toContain('AI Insights');
    expect(screen.getAllByRole('button', { name: 'Delete Goldbell AI' }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});
