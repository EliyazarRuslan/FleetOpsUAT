import type { SemanticTone } from '@/components/ui/statusTones';
import type { AiProviderView, AiUsageView } from './types';

/* Central tone/label maps for AI provider badges (DESIGN_SYSTEM §9: no inline colours). */

export type TestState = 'passed' | 'failed' | 'never';
export type SourceState = 'admin' | 'env' | 'none' | 'problem';

export const TEST_TONE: Record<TestState, SemanticTone> = { passed: 'success', failed: 'danger', never: 'neutral' };
export const TEST_LABEL: Record<TestState, string> = { passed: 'Passed', failed: 'Failed', never: 'Never tested' };

export const SOURCE_TONE: Record<SourceState, SemanticTone> = { admin: 'success', env: 'neutral', none: 'warning', problem: 'danger' };
export const SOURCE_LABEL: Record<SourceState, string> = {
  admin: 'Set here',
  env: 'Environment default',
  none: 'Not configured',
  problem: 'Problem',
};

export const TOOLS_TONE: Record<'yes' | 'no', SemanticTone> = { yes: 'success', no: 'neutral' };
export const TOOLS_LABEL: Record<'yes' | 'no', string> = { yes: 'Supported', no: 'Not supported' };

export function testState(p: Pick<AiProviderView, 'lastTestOk'>): TestState {
  if (p.lastTestOk === null) return 'never';
  return p.lastTestOk ? 'passed' : 'failed';
}

export function sourceState(u: Pick<AiUsageView, 'source' | 'problem'>): SourceState {
  return u.problem ? 'problem' : u.source;
}

/** Why a provider cannot serve a usage, or null when it can. */
export function ineligibleReason(p: AiProviderView, u: AiUsageView): string | null {
  if (p.lastTestOk !== true) return 'last test failed';
  if (u.requiresTools && !p.supportsTools) return 'no tool calling';
  return null;
}
