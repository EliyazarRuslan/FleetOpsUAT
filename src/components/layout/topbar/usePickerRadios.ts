import { useId, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import type { ThemeChoiceOptions } from '@/components/providers/useTheme';

const MOVES = new Map([['ArrowRight', 1], ['ArrowDown', 1], ['ArrowLeft', -1], ['ArrowUp', -1], [' ', 0]]);

export type PickerChange<T> = (id: T, options?: ThemeChoiceOptions) => void;

/** Handle keys directly so a keyboard choice never also sends an immediate click save. */
export function usePickerRadios<T extends string>(choices: readonly { id: T }[], value: T, onChange: PickerChange<T>) {
  const name = useId();
  const inputs = useRef(new Map<T, HTMLInputElement>());

  function keyDown(event: KeyboardEvent<HTMLInputElement>, id: T) {
    const delta = MOVES.get(event.key);
    if (delta === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const index = choices.findIndex(choice => choice.id === id);
    const next = choices[(index + delta + choices.length) % choices.length].id;
    inputs.current.get(next)?.focus();
    if (next !== value) onChange(next, { animate: false, defer: true });
  }

  return (id: T) => ({
    type: 'radio',
    className: 'tp-radio',
    name,
    value: id,
    checked: id === value,
    tabIndex: id === value ? 0 : -1,
    ref: (input: HTMLInputElement | null) => {
      if (input) inputs.current.set(id, input);
      else inputs.current.delete(id);
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => keyDown(event, id),
    // Safari may leave focus on the previous radio after a pointer selection.
    onClick: (event: MouseEvent<HTMLInputElement>) => event.currentTarget.focus({ preventScroll: true }),
    onChange: () => onChange(id),
  });
}
