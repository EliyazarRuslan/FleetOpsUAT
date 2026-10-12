import { createContext, use } from 'react';

/**
 * The open Dialog's guarded close request: closes straight away, or asks
 * "Discard changes?" first when the dialog was given `dirty`. Footer Cancel
 * buttons use it so every close path goes through the same guard.
 */
export const DialogCloseContext = createContext<(() => void) | null>(null);

export function useDialogClose(): (() => void) | null {
  return use(DialogCloseContext);
}

/** Standard dialog title: "Verb noun · PLATE" (plate omitted when unknown). */
export function modalTitle(action: string, plate?: string | null): string {
  const p = plate?.trim();
  return p ? `${action} · ${p.toUpperCase()}` : action;
}
