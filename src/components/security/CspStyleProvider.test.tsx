// @vitest-environment jsdom
import React, { act, type CSSProperties } from 'react';
import { render, cleanup } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CspStyleProvider, { useCspStyle } from './CspStyleProvider';

const inserted = vi.hoisted(() => ({ callbacks: [] as Array<() => React.ReactNode> }));
vi.mock('next/navigation', () => ({
  useServerInsertedHTML: (callback: () => React.ReactNode) => inserted.callbacks.push(callback),
}));

function Styled({ style }: { style?: CSSProperties }) {
  return <div data-testid="styled" className={useCspStyle(style)}>Content</div>;
}

function tree(style?: CSSProperties, nonce = 'document-nonce') {
  return <CspStyleProvider nonce={nonce}><Styled style={style} /></CspStyleProvider>;
}

function serverRender(node: React.ReactNode) {
  vi.stubGlobal('window', undefined);
  try {
    const html = renderToString(node);
    const flush = inserted.callbacks.at(-1)!;
    const styles = renderToStaticMarkup(flush());
    return { html, styles, flush };
  } finally {
    vi.unstubAllGlobals();
  }
}

beforeEach(() => { inserted.callbacks.length = 0; });
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('style[id^="fleetops-style-"]').forEach((node) => node.remove());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('CspStyleProvider', () => {
  it('collects nonced SSR styles outside the element and flushes once', () => {
    const result = serverRender(tree({ width: 45, opacity: 0.6 }));
    expect(result.html).not.toContain('style=');
    expect(result.html).not.toContain('<style');
    expect(result.styles).toContain('nonce="document-nonce"');
    expect(result.styles).toContain('width:45px;opacity:0.6');
    expect(result.styles).not.toContain('precedence');
    expect(renderToStaticMarkup(result.flush())).toBe('');
  });

  it('isolates CSS and nonces between server requests', () => {
    const first = serverRender(tree({ width: 10 }, 'request-one'));
    const second = serverRender(tree({ width: 20 }, 'request-two'));
    expect(first.styles).toContain('width:10px');
    expect(second.styles).toContain('width:20px');
    expect(second.styles).not.toContain('request-one');
    expect(second.styles).not.toContain('width:10px');
  });

  it('does not emit a stylesheet for an absent style', () => {
    expect(serverRender(tree()).styles).toBe('');
  });

  it('adopts the SSR stylesheet during hydration and removes it on unmount', async () => {
    const result = serverRender(tree({ width: 45 }));
    document.head.insertAdjacentHTML('beforeend', result.styles);
    const original = document.head.querySelector('style[id^="fleetops-style-"]')!;
    const container = document.createElement('div');
    container.innerHTML = result.html;
    document.body.appendChild(container);
    let root!: Root;
    await act(async () => { root = hydrateRoot(container, tree({ width: 45 })); });
    expect(document.head.querySelectorAll('style[id^="fleetops-style-"]')).toHaveLength(1);
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBe(original);
    expect(original.textContent).toContain('width:45px');
    await act(async () => root.unmount());
    expect(original.isConnected).toBe(false);
    container.remove();
  });

  it('deduplicates streamed copies and hydrates the newest stylesheet', async () => {
    const result = serverRender(tree({ width: 45 }));
    document.head.insertAdjacentHTML('beforeend', result.styles.replace('width:45px', 'width:10px') + result.styles);
    const latest = document.head.querySelectorAll('style[id^="fleetops-style-"]')[1];
    const container = document.createElement('div');
    container.innerHTML = result.html;
    document.body.appendChild(container);
    let root!: Root;
    await act(async () => { root = hydrateRoot(container, tree({ width: 45 })); });
    expect(document.head.querySelectorAll('style[id^="fleetops-style-"]')).toHaveLength(1);
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBe(latest);
    expect(latest.textContent).not.toContain('width:10px');
    await act(async () => root.unmount());
    container.remove();
  });

  it('updates one rule, keeps the document nonce across refresh, and clears absent styles', () => {
    const { rerender, unmount } = render(tree({ width: 10 }, 'initial'));
    const original = document.head.querySelector('style[id^="fleetops-style-"]') as HTMLStyleElement;
    expect(original.nonce).toBe('initial');
    rerender(tree({ width: 20 }, 'new-rsc-request'));
    expect(document.head.querySelectorAll('style[id^="fleetops-style-"]')).toHaveLength(1);
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBe(original);
    expect(original.nonce).toBe('initial');
    expect(original.textContent).toContain('width:20px');
    expect(original.textContent).not.toContain('width:10px');
    rerender(tree(undefined, 'new-rsc-request'));
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBeNull();
    rerender(tree({ height: 30 }, 'new-rsc-request'));
    expect(document.head.querySelector('style[id^="fleetops-style-"]')?.textContent).toContain('height:30px');
    unmount();
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBeNull();
  });

  it('clears an SSR stylesheet when the hydrated element later removes its style', async () => {
    const result = serverRender(tree({ height: 50 }));
    document.head.insertAdjacentHTML('beforeend', result.styles);
    const container = document.createElement('div');
    container.innerHTML = result.html;
    document.body.appendChild(container);
    let root!: Root;
    await act(async () => { root = hydrateRoot(container, tree({ height: 50 })); });
    await act(async () => root.render(tree(undefined)));
    expect(document.head.querySelector('style[id^="fleetops-style-"]')).toBeNull();
    expect(container.querySelector('[data-testid="styled"]')?.className).toBe('');
    await act(async () => root.unmount());
    container.remove();
  });

  it('requires the provider for styled production elements', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => serverRender(<Styled style={{ width: 1 }} />)).toThrow(/CspStyleProvider/);
  });

  it('requires a document nonce for styled production elements', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => serverRender(tree({ width: 1 }, ''))).toThrow(/nonce/);
  });
});
