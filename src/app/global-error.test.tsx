// @vitest-environment jsdom
import { act, fireEvent } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import GlobalError from './global-error';

it('renders a complete CSP-safe error document without depending on the root provider', () => {
  const error = Object.assign(new Error('Private backend detail'), { digest: 'request-123' });
  const html = renderToStaticMarkup(<GlobalError error={error} retry={() => {}} />);
  const document = new DOMParser().parseFromString(html, 'text/html');

  expect(document.documentElement.lang).toBe('en-GB');
  expect(document.title).toBe('FleetOps — Something went wrong');
  expect(document.querySelector('meta[name="viewport"]')?.getAttribute('content')).toBe('width=device-width, initial-scale=1');
  expect(document.querySelector('[style], style, script')).toBeNull();
  expect(document.querySelector('main h1')?.textContent).toBe('Something went wrong');
  expect(document.querySelector('a')?.getAttribute('href')).toBe('/');
  expect(html).toContain('request-123');
  expect(html).not.toContain('Private backend detail');
});

it('hydrates without provider state and invokes Next retry from the recovery button', async () => {
  const retry = vi.fn();
  const tree = <GlobalError error={new Error('temporary failure')} retry={retry} />;
  document.open();
  // react-doctor-disable-next-line react-doctor/no-document-write -- test harness: global-error owns <html>, so hydrateRoot(document) needs the SSR markup as the whole document; jsdom only, never shipped
  document.write(`<!DOCTYPE html>${renderToString(tree)}`);
  document.close();
  Object.assign(document.documentElement.dataset, { theme: 'plum', mode: 'dark', chrome: 'dark' });
  const onRecoverableError = vi.fn();
  let root!: Root;
  try {
    await act(async () => { root = hydrateRoot(document, tree, { onRecoverableError }); });
    for (const key of ['theme', 'mode', 'chrome']) expect(document.documentElement.dataset[key]).toBeUndefined();
    fireEvent.click(document.querySelector('button')!);
    expect(retry).toHaveBeenCalledOnce();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(document.querySelector('[style], style, script')).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});
