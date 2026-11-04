'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import {
  ASSISTANT_TAB_KEY, ASSISTANT_TABS, isTabId, pruneForeignHistory, readStored, tabById, writeStored, type AssistantTabId,
} from './assistantTabs';
import AssistantConversationView from './AssistantConversationView';
import AssistantHeader from './AssistantHeader';
import { useAssistant } from './useAssistant';
import { useAssistantConversation } from './useAssistantConversation';
import { useIsDesktop } from './useIsDesktop';

function readTab(): AssistantTabId {
  const stored = readStored(ASSISTANT_TAB_KEY);
  return isTabId(stored) ? stored : 'fleetops';
}

function firstNameOf(fullName: string): string | null {
  return fullName.trim().split(/\s+/)[0] || null;
}

/**
 * The FleetOps assistant (FleetOps | General tabs).
 * - lg+: a docked, non-modal right column beside <main> (main shrinks).
 * - below lg: a full-screen modal sheet, focus-trapped; Esc closes.
 * Both conversations live here, so each tab keeps its history (and any
 * pending reply) while the other is shown.
 */
interface AssistantPanelProps {
  userName: string;
  /** Scopes the stored history: one user never reads another's conversation. */
  userId: number;
}

export default function AssistantPanel({ userName, userId }: AssistantPanelProps) {
  const { open, close } = useAssistant();
  const isDesktop = useIsDesktop();
  const [tabId, setTabId] = useState<AssistantTabId>(readTab);
  const fleetops = useAssistantConversation(ASSISTANT_TABS[0], userId);
  const general = useAssistantConversation(ASSISTANT_TABS[1], userId);
  const panelRef = useRef<HTMLElement | null>(null);
  const setPanel = useCallback((el: HTMLElement | null) => { panelRef.current = el; }, []);
  const baseId = useId();

  // External-storage sync: drop other users' and legacy unscoped history.
  useEffect(() => {
    pruneForeignHistory(userId);
  }, [userId]);

  useFocusTrap(open && !isDesktop, panelRef, { onEscape: close });

  if (!open) return null;

  const tab = tabById(tabId);
  const conversation = tab.id === 'general' ? general : fleetops;
  const titleId = `${baseId}-title`;
  const tabDomId = (id: AssistantTabId) => `${baseId}-tab-${id}`;
  const panelDomId = (id: AssistantTabId) => `${baseId}-panel-${id}`;
  const selectTab = (id: AssistantTabId) => {
    setTabId(id);
    writeStored(ASSISTANT_TAB_KEY, id);
  };

  const body: ReactNode = (
    <>
      <AssistantHeader
        titleId={titleId}
        tab={tab}
        tabDomId={tabDomId}
        panelDomId={panelDomId}
        canClear={conversation.messages.length > 0 && !conversation.isSending}
        onSelectTab={selectTab}
        onClear={conversation.clear}
        onMinimize={close}
      />
      <div role="tabpanel" id={panelDomId(tab.id)} aria-labelledby={tabDomId(tab.id)} className="flex min-h-0 flex-1 flex-col">
        <AssistantConversationView
          key={tab.id}
          tab={tab}
          conversation={conversation}
          firstName={firstNameOf(userName)}
          inputId={`${baseId}-input-${tab.id}`}
        />
      </div>
    </>
  );

  if (isDesktop) {
    return (
      <aside
        ref={setPanel}
        aria-labelledby={titleId}
        className="flex h-full w-[var(--assistant-panel-width)] shrink-0 flex-col border-l border-warm-border bg-surface-raised"
      >
        {body}
      </aside>
    );
  }

  return (
    // Non-modal <dialog open> + our own trap: showModal() would make the whole
    // app inert and could not be restored open after a reload.
    <dialog
      open
      ref={setPanel}
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[1100] m-0 flex size-full max-h-none max-w-none flex-col border-0 bg-surface-raised p-0 text-ink csp-static-799a0552b1b9"
    >
      {body}
    </dialog>
  );
}
