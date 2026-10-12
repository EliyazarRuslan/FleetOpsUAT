import { useSyncExternalStore } from 'react';

/**
 * Every app modal and drawer (Dialog primitive and the hand-rolled overlays)
 * marks its panel `aria-modal="true"`. Non-modal panels — the assistant itself,
 * popovers, the slot-capacity <dialog open> — don't, so they never count.
 */
const MODAL_SELECTOR = '[aria-modal="true"]';

/** True while any modal or drawer is mounted in `root`. */
export function isModalOpen(root: ParentNode): boolean {
  return root.querySelector(MODAL_SELECTOR) !== null;
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-modal'],
  });
  return () => observer.disconnect();
}

const getSnapshot = () => isModalOpen(document);
const getServerSnapshot = () => false;

/**
 * Use to step a floating control (the assistant bubble) out of the way while a
 * modal or drawer is open, so it never covers the dialog's own buttons. Reads
 * the DOM rather than a context so every overlay — including ones that don't
 * use the shared Dialog — is detected without opting in.
 */
export function useModalOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
