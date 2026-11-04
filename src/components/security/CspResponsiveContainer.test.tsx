// @vitest-environment jsdom
import { act, createRef, type ComponentPropsWithRef, type ReactNode } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ResponsiveContainer } from 'recharts';
import CspResponsiveContainer from './CspResponsiveContainer';
import { CspStyleProvider } from './CspStyleProvider';

type ChartProps = ComponentPropsWithRef<typeof ResponsiveContainer>;
const m = vi.hoisted(() => ({ inserted: [] as Array<() => ReactNode>, chartProps: [] as ChartProps[] }));

vi.mock('next/navigation', () => ({
  useServerInsertedHTML: (callback: () => ReactNode) => m.inserted.push(callback),
}));
vi.mock('recharts', () => ({
  ResponsiveContainer: (props: ChartProps) => {
    m.chartProps.push(props);
    return <div ref={props.ref} data-testid="mounted-chart">{props.children}</div>;
  },
}));

let root: Root | undefined;
function serverRender(node: ReactNode) {
  vi.stubGlobal('window', undefined);
  try {
    const html = renderToString(node);
    const css = m.inserted.map((insert) => renderToStaticMarkup(insert())).join('');
    return { html, css };
  } finally {
    vi.unstubAllGlobals();
  }
}

beforeEach(() => {
  m.inserted.length = 0;
  m.chartProps.length = 0;
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

it('reserves responsive chart dimensions using registered CSS during SSR', () => {
  const { html, css } = serverRender(
    <CspStyleProvider nonce="chart-test">
      <CspResponsiveContainer id="fleet-chart" className="fleet-chart" width="100%" height={240} minWidth={24} minHeight={120} maxHeight={300} style={{ marginTop: 8 }}>
        <span>Chart content</span>
      </CspResponsiveContainer>
    </CspStyleProvider>,
  );

  expect(html).not.toMatch(/\sstyle\s*=/i);
  expect(html).toContain('id="fleet-chart"');
  expect(html).toContain('recharts-responsive-container fleet-chart');
  expect(html).not.toContain('Chart content');
  expect(m.chartProps).toHaveLength(0);
  expect(css).toContain('width:100%');
  expect(css).toContain('height:240px');
  expect(css).toContain('min-width:24px');
  expect(css).toContain('min-height:120px');
  expect(css).toContain('max-height:300px');
  expect(css).toContain('margin-top:8px');
});

it('hydrates the shell before forwarding sizing, children, refs, and resize callbacks to Recharts', async () => {
  const onResize = vi.fn();
  const ref = createRef<HTMLDivElement>();
  const children = <span>Interactive chart</span>;
  const props: ChartProps = {
    width: '90%', height: 280, minWidth: 100, minHeight: 200, maxHeight: 400,
    aspect: 2, debounce: 50, initialDimension: { width: 600, height: 300 },
    id: 'interactive-chart', className: 'chart-shell', style: { marginBottom: 12 },
    onResize, ref, children,
  };
  const tree = <CspStyleProvider nonce="chart-test"><CspResponsiveContainer {...props} /></CspStyleProvider>;
  const container = document.createElement('div');
  const server = serverRender(tree);
  container.innerHTML = server.html;
  document.head.insertAdjacentHTML('beforeend', server.css);
  document.body.append(container);
  const onRecoverableError = vi.fn();

  await act(async () => {
    root = hydrateRoot(container, tree, { onRecoverableError });
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.textContent).toBe('Interactive chart');
  expect(ref.current).toBe(container.querySelector('[data-testid="mounted-chart"]'));
  const forwarded = m.chartProps.at(-1)!;
  expect(forwarded).toEqual(props);
  forwarded.onResize?.(720, 360);
  expect(onResize).toHaveBeenCalledWith(720, 360);
});
