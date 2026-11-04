'use client';

import {
  createContext, useContext, useId, useInsertionEffect, useRef, useState,
  type CSSProperties, type ReactNode,
} from 'react';
import { useServerInsertedHTML } from 'next/navigation';
import { cspStyleIdentity, serializeCspStyle } from '@/lib/csp-style';

interface StyleRegistry {
  nonce: string;
  pending: Map<string, string>;
  emitted: Map<string, string>;
}

const CspStyleContext = createContext<StyleRegistry | null>(null);

/** One registry per SSR request and one original CSP nonce per browser document. */
export function CspStyleProvider({ nonce, children }: { nonce?: string; children: ReactNode }) {
  const [registry] = useState<StyleRegistry>(() => ({
    nonce: nonce ?? '', pending: new Map(), emitted: new Map(),
  }));

  useServerInsertedHTML(() => {
    const pending = Array.from(registry.pending);
    registry.pending.clear();
    for (const [id, css] of pending) registry.emitted.set(id, css);
    // Ordinary style tags retain their nonce. React's href/precedence hoisting
    // requires a separate renderer style nonce that this Next version omits.
    return <>{pending.map(([id, css]) => <style key={id} id={id} nonce={registry.nonce}>{css}</style>)}</>;
  });

  return <CspStyleContext.Provider value={registry}>{children}</CspStyleContext.Provider>;
}

/**
 * Returns a class without changing the source element, its children, or its ref.
 * Server CSS is flushed before streamed content; client CSS is installed before
 * layout effects. A stable ID owns one rule, including after a style is removed.
 */
export function useCspStyle(style: CSSProperties | undefined): string {
  const registry = useContext(CspStyleContext);
  const identity = cspStyleIdentity(useId());
  const declarations = serializeCspStyle(style);
  const css = declarations ? `.${identity.className}{${declarations}}` : '';
  const nodeRef = useRef<HTMLStyleElement | null>(null);
  const nonce = registry?.nonce ?? '';

  // Existing isolated component tests intentionally omit application providers.
  // Real renders must use the provider so SSR and client CSS share the nonce.
  if (css && !registry && process.env.NODE_ENV !== 'test') {
    throw new Error('Styled elements must be rendered inside CspStyleProvider');
  }
  if (css && !nonce && process.env.NODE_ENV !== 'test') {
    throw new Error('CspStyleProvider requires the document CSP nonce');
  }

  if (typeof window === 'undefined' && registry) {
    const previous = registry.emitted.get(identity.id) ?? '';
    if (previous !== css) registry.pending.set(identity.id, css);
    else registry.pending.delete(identity.id);
  }

  useInsertionEffect(() => {
    const matches = Array.from(document.querySelectorAll<HTMLStyleElement>(`style[id="${identity.id}"]`));
    // A suspended server render may flush a newer rule for the same identity.
    // Adopt its last version and discard older streamed copies during hydration.
    const existing = matches.pop();
    for (const duplicate of matches) duplicate.remove();
    if (!css) {
      existing?.remove();
      nodeRef.current?.remove();
      nodeRef.current = null;
      return;
    }
    const element = existing ?? document.createElement('style');
    element.id = identity.id;
    element.nonce = nonce;
    if (element.textContent !== css) element.textContent = css;
    if (!element.isConnected) document.head.appendChild(element);
    nodeRef.current = element;
  }, [identity.id, css, nonce]);

  useInsertionEffect(() => () => {
    nodeRef.current?.remove();
    nodeRef.current = null;
  }, [identity.id]);

  return declarations ? identity.className : '';
}

export default CspStyleProvider;
