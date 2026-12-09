/**
 * Callback ref that focuses its element once, when it mounts — what `autoFocus`
 * did for the inline editors that open on a user's click (Rename, Add row, Edit).
 * Module-level, so React keeps the same ref and never re-runs it on re-render.
 */
export function focusOnMount(element: HTMLElement | null): void {
  element?.focus();
}
