import { useState } from 'react';

/**
 * Collapsed state for a backlog section that a KPI tile can force open:
 * bumping `openSignal` re-opens it (adjust-state-during-render with a
 * seen-guard, no effect).
 */
export function useCollapsible(initiallyCollapsed: boolean, openSignal: number) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  return { collapsed, toggle: () => setCollapsed((c) => !c) };
}
