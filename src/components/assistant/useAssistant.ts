/* Assistant open/close context + consumer hook — separate from
 * AssistantProvider.tsx so the provider file exports only a component. */

import { createContext, use, type RefObject } from 'react';

export interface AssistantContextValue {
  open: boolean;
  /** Opens (closing any popover) or closes the panel. */
  toggle: () => void;
  /** Closes the panel and returns focus to the ✦ trigger. */
  close: () => void;
  /** The top-bar ✦ button: focus returns here when the panel closes. */
  triggerRef: RefObject<HTMLButtonElement | null>;
}

export const AssistantContext = createContext<AssistantContextValue>({
  open: false,
  toggle: () => {},
  close: () => {},
  triggerRef: { current: null },
});

export function useAssistant(): AssistantContextValue {
  return use(AssistantContext);
}

/** Composer marker: the provider focuses it when the panel is opened. */
export const COMPOSER_SELECTOR = '[data-assistant-composer]';
