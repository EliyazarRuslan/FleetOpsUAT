// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Input from './Input';
import Textarea from './textarea';
import { CONTROL_CLS } from './form/controlStyles';

afterEach(cleanup);

for (const Field of [Input, Textarea]) {
  it.each(['disabled', 'readOnly'])('%s ' + Field.name + ' keeps the locked value readable', (state) => {
    const { container } = render(
      <Field aria-label="Plate" value="SGX1234A" {...{ [state]: true }} onChange={() => {}} />,
    );
    const field = screen.getByLabelText('Plate');
    const shell = container.querySelector('[data-locked="true"]');
    expect(shell).toHaveClass('relative', 'w-full', '@container');
    expect(field.parentElement).toBe(shell);
    expect(field).toHaveClass('kit-text-field', 'text-ink', 'bg-muted-bg', 'cursor-default', 'focus-visible:outline-focus');
    expect(field.className).toMatch(/@min-\[96px\]:\S*pr-9/);
    expect(field.className).not.toContain('disabled:text-disabled-fg');
    const lock = shell?.querySelector('[data-locked-adornment]');
    expect(lock).toHaveClass('hidden', '@min-[96px]:block', 'pointer-events-none', 'absolute', 'right-3', 'text-neutral-500');
    expect(lock).toHaveClass(...(Field === Textarea ? ['top-3'] : ['top-1/2', '-translate-y-1/2']));
    expect(lock?.querySelector('svg[aria-hidden="true"][width="14"][height="14"]')).toBeTruthy();
  });

  it(Field.name + ' preserves the error border and caller width when locked', () => {
    const { container } = render(<Field label="Plate" className="w-40" disabled error="Invalid plate" />);
    expect(container.firstElementChild).toHaveClass('w-40');
    expect(screen.getByLabelText('Plate').className).toContain('var(--color-danger)');
    expect(screen.getByText('Invalid plate').closest('[data-locked]')).toBeNull();
  });

  it(Field.name + ' has no locked treatment while editable', () => {
    const { container } = render(<Field label="Plate" />);
    expect(container.querySelector('[data-locked], [data-locked-adornment]')).toBeNull();
    expect(screen.getByLabelText('Plate')).toHaveClass('bg-surface-raised');
  });
}

it('shared native fields keep full ink for readonly and disabled values', () => {
  for (const variant of ['[&[readonly]]', 'disabled']) {
    expect(CONTROL_CLS).toContain(variant + ':text-ink');
    expect(CONTROL_CLS).toContain(variant + ':bg-muted-bg');
  }
});
