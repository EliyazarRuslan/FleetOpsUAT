import type { CSSProperties } from 'react';

// React's numeric style semantics, including SVG properties. Prefixed versions
// are unitless as well; dimensional properties receive px unless they are zero.
const UNITLESS = new Set([
  'animationIterationCount', 'aspectRatio', 'borderImageOutset', 'borderImageSlice',
  'borderImageWidth', 'boxFlex', 'boxFlexGroup', 'boxOrdinalGroup', 'columnCount',
  'columns', 'flex', 'flexGrow', 'flexPositive', 'flexShrink', 'flexNegative',
  'flexOrder', 'gridArea', 'gridRow', 'gridRowEnd', 'gridRowSpan', 'gridRowStart',
  'gridColumn', 'gridColumnEnd', 'gridColumnSpan', 'gridColumnStart', 'fontWeight',
  'lineClamp', 'lineHeight', 'opacity', 'order', 'orphans', 'scale', 'tabSize',
  'widows', 'zIndex', 'zoom', 'fillOpacity', 'floodOpacity', 'stopOpacity',
  'strokeDasharray', 'strokeDashoffset', 'strokeMiterlimit', 'strokeOpacity', 'strokeWidth',
]);

function unitless(property: string): boolean {
  const base = property.replace(/^(?:Webkit|Moz|ms|O)([A-Z])/, (_, letter: string) => letter.toLowerCase());
  return UNITLESS.has(base);
}

function propertyName(property: string): string {
  if (property.startsWith('--')) {
    if (!/^--[A-Za-z0-9_-]+$/.test(property)) {
      throw new Error(`Invalid CSP style property name: ${property}`);
    }
    return property;
  }
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(property)) {
    throw new Error(`Invalid CSP style property name: ${property}`);
  }
  if (property === 'cssFloat') return 'float';
  return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^ms-/, '-ms-');
}

function valueText(property: string, value: unknown): string | null {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`CSP style ${property} requires a finite number`);
    }
    return value === 0 || property.startsWith('--') || unitless(property) ? String(value) : `${value}px`;
  }
  if (typeof value !== 'string') {
    throw new Error(`CSP style ${property} requires a string or number`);
  }
  // Values are declarations, never selectors, rules, imports, or resource URLs.
  // Reject escapes/comments too so blocked function names cannot be disguised.
  // Slash itself remains legal for modern colors and aspect-ratio syntax.
  if (/[;{}<>\\@\u0000-\u001f\u007f]/.test(value)
    || /\/\*|\*\/|!\s*important|(?:url|expression|(?:-webkit-)?image-set|image|src)\s*\(/i.test(value)) {
    throw new Error(`Unsafe CSP style value for ${property}`);
  }
  return value.trim() || null;
}

/** Serialize trusted style properties without permitting CSS rule injection. */
export function serializeCspStyle(style: CSSProperties | undefined): string {
  if (style === undefined) return '';
  if (style === null || typeof style !== 'object' || Array.isArray(style)) {
    throw new Error('CSP style must be a property object');
  }
  const declarations: string[] = [];
  // Preserve insertion order: shorthand/longhand precedence matches React style.
  for (const [property, value] of Object.entries(style)) {
    const name = propertyName(property);
    const serialized = valueText(property, value);
    if (serialized !== null) declarations.push(`${name}:${serialized}`);
  }
  return declarations.join(';');
}

/** Encoding every code point avoids both CSS escaping and punctuation collisions. */
export function cspStyleIdentity(reactId: string): { className: string; id: string } {
  const safeId = Array.from(reactId, (character) => character.codePointAt(0)!.toString(16)).join('-');
  return { className: `csp-${safeId}`, id: `fleetops-style-${safeId}` };
}
