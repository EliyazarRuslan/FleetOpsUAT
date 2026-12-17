// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GenericEditableCell from './GenericEditableCell';

vi.mock('@/hooks/usePeopleDirectory', () => ({ usePeopleDirectory: () => ({ name: (code: string) => code }) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each(['long', 'cce'] as const)('only the edit button takes focus for overflowing %s cells', kind => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(101);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  const props = { column: { key: 'owner', label: 'Owner', kind }, value: 'ABCD', rowId: '1', onSave: vi.fn() };
  const { rerender } = render(<GenericEditableCell {...props} />);
  expect(screen.getByRole('button').querySelector('[tabindex]')).toBeNull();
  rerender(<GenericEditableCell {...props} disabled />);
  expect(screen.getByText('ABCD').tabIndex).toBe(0);
});
