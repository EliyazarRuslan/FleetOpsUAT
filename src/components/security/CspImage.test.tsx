// @vitest-environment jsdom
import { act, createRef, type ReactNode, type SyntheticEvent } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getImageProps } from 'next/image';
import CspImage from './CspImage';
import { CspStyleProvider } from './CspStyleProvider';

const m = vi.hoisted(() => ({ inserted: [] as Array<() => ReactNode> }));
vi.mock('next/navigation', () => ({
  useServerInsertedHTML: (callback: () => ReactNode) => m.inserted.push(callback),
}));

beforeEach(() => { m.inserted.length = 0; });
afterEach(cleanup);

function serverRender(node: ReactNode) {
  vi.stubGlobal('window', undefined);
  try {
    const html = renderToStaticMarkup(node);
    const css = m.inserted.map((insert) => renderToStaticMarkup(insert())).join('');
    return { html, css };
  } finally {
    vi.unstubAllGlobals();
  }
}

it('renders optimized fill images immediately with the Next srcset and registered sizing rules', () => {
  const input = { src: '/uploads/recovery/photo.jpg', alt: 'Recovery photo', fill: true, sizes: '72px', className: 'object-cover' };
  const expected = getImageProps(input).props;
  const { html, css } = serverRender(<CspStyleProvider nonce="image-test"><CspImage {...input} /></CspStyleProvider>);
  const host = document.createElement('div');
  host.innerHTML = html;
  const image = host.querySelector('img')!;

  expect(image).toBeTruthy();
  expect(image.hasAttribute('style')).toBe(false);
  expect(image.getAttribute('src')).toBe(expected.src);
  expect(image.getAttribute('srcset')).toBe(expected.srcSet);
  expect(image.getAttribute('sizes')).toBe('72px');
  expect(image.getAttribute('loading')).toBe('lazy');
  expect(image.getAttribute('decoding')).toBe('async');
  expect(image.classList.contains('object-cover')).toBe(true);
  expect(css).toContain('position:absolute');
  expect(css).toContain('width:100%');
  expect(css).toContain('height:100%');
});

it('preserves unoptimized signatures and width/height attributes without inline styles', () => {
  const { html } = serverRender(
    <CspStyleProvider nonce="image-test">
      <CspImage src="/api/files/signature.png" alt="Customer signature" width={320} height={128} unoptimized className="w-auto h-auto" />
    </CspStyleProvider>,
  );
  const host = document.createElement('div');
  host.innerHTML = html;
  const image = host.querySelector('img')!;

  expect(image.getAttribute('src')).toBe('/api/files/signature.png');
  expect(image.hasAttribute('srcset')).toBe(false);
  expect(image.getAttribute('width')).toBe('320');
  expect(image.getAttribute('height')).toBe('128');
  expect(image.getAttribute('alt')).toBe('Customer signature');
  expect(image.hasAttribute('style')).toBe(false);
});

it('forwards the image ref and load/error events, retaining the recovery photo error handler', () => {
  const ref = createRef<HTMLImageElement>();
  const onLoad = vi.fn();
  const onLoadingComplete = vi.fn();
  const onError = vi.fn((event: SyntheticEvent<HTMLImageElement>) => { event.currentTarget.style.display = 'none'; });
  const { getByAltText } = render(
    <CspStyleProvider nonce="image-test">
      <CspImage ref={ref} src="/uploads/photo.jpg" alt="Preview" width={72} height={72} onLoad={onLoad} onLoadingComplete={onLoadingComplete} onError={onError} />
    </CspStyleProvider>,
  );
  const image = getByAltText('Preview') as HTMLImageElement;

  expect(ref.current).toBe(image);
  expect(image.hasAttribute('style')).toBe(false);
  fireEvent.load(image);
  expect(onLoad).toHaveBeenCalledOnce();
  expect(onLoad.mock.calls[0][0].target).toBe(image);
  expect(onLoadingComplete).toHaveBeenCalledWith(image);
  fireEvent.error(image);
  expect(onError).toHaveBeenCalledOnce();
  expect(image.style.display).toBe('none');
});

it.each([0, 72])('delivers an image result completed before hydration (natural width %i)', async (naturalWidth) => {
  const onLoad = vi.fn();
  const onError = vi.fn();
  const tree = <CspStyleProvider nonce="image-test"><CspImage src="/uploads/photo.jpg" alt="Cached preview" width={72} height={72} onLoad={onLoad} onError={onError} /></CspStyleProvider>;
  const container = document.createElement('div');
  container.innerHTML = renderToString(tree);
  document.body.append(container);
  const image = container.querySelector('img')!;
  Object.defineProperty(image, 'complete', { value: true });
  Object.defineProperty(image, 'naturalWidth', { value: naturalWidth });
  const onRecoverableError = vi.fn();
  let root!: Root;

  try {
    await act(async () => { root = hydrateRoot(container, tree, { onRecoverableError }); });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(naturalWidth ? onLoad : onError).toHaveBeenCalledOnce();
    expect(naturalWidth ? onError : onLoad).not.toHaveBeenCalled();
    expect(image.hasAttribute('style')).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
