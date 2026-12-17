import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import RevisionDiff from './RevisionDiff';

it.each([0.001, -0.001, 0])('displays a neutral subtotal for %s', subtotalDelta => {
  const diff = { fromRevision: 1, toRevision: 2, added: [], removed: [], changed: [], subtotalDelta };
  expect(renderToStaticMarkup(<RevisionDiff diff={diff} />)).toContain('Subtotal ±SGD 0.00');
});
