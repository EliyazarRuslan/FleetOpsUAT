import type { CSSProperties } from 'react';
import { describe, expect, it } from 'vitest';
import { cspStyleIdentity, serializeCspStyle } from './csp-style';

describe('serializeCspStyle', () => {
  it('preserves React units, declaration order, prefixes, and custom properties', () => {
    const style = {
      margin: 12, marginTop: 0, opacity: 0.4, lineHeight: 1.5,
      flexGrow: 1, gridRow: 2, strokeWidth: 2, WebkitLineClamp: 3,
      WebkitBackdropFilter: 'blur(8px)', msTransition: 'opacity 1s',
      '--progress': 0.5, '--fill': 'var(--color-primary)',
    } as CSSProperties;
    expect(serializeCspStyle(style)).toBe(
      'margin:12px;margin-top:0;opacity:0.4;line-height:1.5;flex-grow:1;grid-row:2;stroke-width:2;-webkit-line-clamp:3;-webkit-backdrop-filter:blur(8px);-ms-transition:opacity 1s;--progress:0.5;--fill:var(--color-primary)',
    );
  });

  it('allows the existing token, calculation, gradient, and font syntax', () => {
    expect(serializeCspStyle({
      background: 'linear-gradient(180deg, var(--color-primary-light) 0%, var(--color-primary) 100%)',
      bottom: 'calc(var(--mobile-nav-height) + env(safe-area-inset-bottom) + 1rem)',
      color: 'rgb(20 30 40 / 0.5)', fontFamily: '"Inter Tight", sans-serif',
      transform: 'translateX(-20%) scaleX(0.5)',
    })).toContain('font-family:"Inter Tight", sans-serif');
  });

  it('treats removed properties and an absent style as empty CSS', () => {
    expect(serializeCspStyle(undefined)).toBe('');
    expect(serializeCspStyle({ color: undefined, height: '', width: null } as unknown as CSSProperties)).toBe('');
  });

  it.each([
    'red;display:none', 'red}body{display:none', '</style><script>x</script>',
    'u\\72l(https://example.com)', '@import "x"', 'u/**/rl(x)',
    'URL (https://example.com)', 'expression(alert(1))',
    'image-set("https://example.com/x" 1x)', 'red\u0000', 'red!important',
  ])('rejects unsafe value %j with an explicit error', (color) => {
    expect(() => serializeCspStyle({ color })).toThrow(/Unsafe CSP style value for color/);
  });

  it.each([NaN, Infinity, -Infinity])('rejects nonfinite numeric values %s', (width) => {
    expect(() => serializeCspStyle({ width })).toThrow(/finite number/);
  });

  it('rejects injected property names and unsupported value types', () => {
    expect(() => serializeCspStyle({ 'color;display': 'red' } as CSSProperties)).toThrow(/property name/);
    expect(() => serializeCspStyle({ color: { toString: () => 'red' } } as unknown as CSSProperties)).toThrow(/string or number/);
  });
});

describe('cspStyleIdentity', () => {
  it('produces deterministic, selector-safe IDs without punctuation collisions', () => {
    const identity = cspStyleIdentity(':R1:');
    expect(identity).toEqual(cspStyleIdentity(':R1:'));
    expect(identity.className).toMatch(/^csp-[a-z0-9-]+$/);
    expect(identity.id).toMatch(/^fleetops-style-[a-z0-9-]+$/);
    expect(cspStyleIdentity(':R1:')).not.toEqual(cspStyleIdentity('_R1_'));
  });
});
