/**
 * Portaled listboxes sit `position: fixed`, so they must close when the
 * trigger moves (the dashboard scrolls inside `<main>`, not the window).
 * A capture-phase scroll listener that closes on *any* scroll also hears
 * `scrollIntoView` / menu overflow and slams the menu shut on the second
 * open — the first open has no portal yet when the align effect runs.
 */
export function scrollOptionIntoMenu(menu: HTMLElement | null, index: number): void {
  const child = menu?.children[index] as HTMLElement | undefined;
  if (!menu || !child) return;
  const top = child.offsetTop;
  const bottom = top + child.offsetHeight;
  if (top < menu.scrollTop) menu.scrollTop = top;
  else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
}

/** True when a scroll event came from the listbox (ignore for close-on-scroll). */
export function isListboxScroll(menu: HTMLElement | null, target: EventTarget | null): boolean {
  return !!(menu && target instanceof Node && menu.contains(target));
}

export function triggerRectMoved(a: DOMRect, b: DOMRect, slop = 1): boolean {
  return Math.abs(a.top - b.top) > slop || Math.abs(a.left - b.left) > slop;
}

/** Close when the trigger actually moves or the viewport resizes. */
export function bindViewportClose(opts: {
  getTrigger: () => HTMLElement | null;
  getMenu: () => HTMLElement | null;
  onClose: () => void;
}): () => void {
  const start = opts.getTrigger()?.getBoundingClientRect();
  let armed = false;
  const armId = requestAnimationFrame(() => { armed = true; });

  function onScroll(e: Event) {
    if (!armed) return;
    if (isListboxScroll(opts.getMenu(), e.target)) return;
    const now = opts.getTrigger()?.getBoundingClientRect();
    if (!start || !now || triggerRectMoved(start, now)) opts.onClose();
  }
  function onResize() { opts.onClose(); }

  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onResize);
  return () => {
    cancelAnimationFrame(armId);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onResize);
  };
}
