// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CspButton, CspSvg, CspSpan, CspTr, CspTd } from './Csp';

afterEach(cleanup);

it('preserves native events, ref and form semantics without emitting a style attribute', () => {
  const ref = createRef<HTMLButtonElement>();
  const click = vi.fn();
  render(<CspButton ref={ref} type="submit" className="existing" style={{ width: 80 }} onClick={click}>Save</CspButton>);
  const button = screen.getByRole('button', { name: 'Save' });
  expect(ref.current).toBe(button);
  expect(button.getAttribute('type')).toBe('submit');
  expect(button.classList.contains('existing')).toBe(true);
  expect(button.hasAttribute('style')).toBe(false);
  fireEvent.click(button);
  expect(click).toHaveBeenCalledTimes(1);
});

it('keeps SSR table and SVG structure free of additional elements and inline styles', () => {
  const html = renderToStaticMarkup(<><table><tbody><CspTr style={{ height: 40 }}><CspTd colSpan={2} style={{ width: 80 }}><CspSpan style={{ opacity: 0.5 }}>Cell</CspSpan></CspTd></CspTr></tbody></table><CspSvg viewBox="0 0 10 10" style={{ height: 120 }}><circle cx={5} cy={5} r={4} /></CspSvg></>);
  expect(html).toMatch(/<tbody><tr class="[^"]+"><td colSpan="2" class="[^"]+"><span/);
  expect(html).toContain('<svg viewBox="0 0 10 10"');
  expect(html).not.toMatch(/<style| style=/);
});
