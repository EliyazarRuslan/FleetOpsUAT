import { describe, expect, it } from 'vitest';
import { nameDialogKey, nameDraft } from './nameDraft';

describe('nameDraft', () => {
  it('an empty add form is clean and cannot submit', () => {
    expect(nameDraft('')).toEqual({ trimmed: '', dirty: false, canSubmit: false, hint: 'Enter a name' });
  });

  it('a typed name is dirty and can submit (trimmed)', () => {
    expect(nameDraft('  VICOM  ', '', 2)).toEqual({ trimmed: 'VICOM', dirty: true, canSubmit: true, hint: null });
  });

  it('enforces the minimum length', () => {
    expect(nameDraft('A', '', 2)).toMatchObject({ canSubmit: false, dirty: true, hint: 'At least 2 characters' });
  });

  it('an unchanged rename is clean and saves nothing', () => {
    expect(nameDraft(' Tyre change ', 'Tyre change', 2)).toMatchObject({ dirty: false, canSubmit: false, hint: 'No changes yet' });
  });

  it('a changed rename can submit', () => {
    expect(nameDraft('Tyre swap', 'Tyre change', 2)).toMatchObject({ dirty: true, canSubmit: true });
  });

  it('clearing a rename is dirty but blocked', () => {
    expect(nameDraft('', 'Tyre change', 2)).toMatchObject({ dirty: true, canSubmit: false, hint: 'Enter a name' });
  });
});

describe('nameDialogKey', () => {
  it('differs per open row so each edit starts from that row', () => {
    expect(nameDialogKey(null)).toBe('closed');
    expect(nameDialogKey({ mode: 'add' })).toBe('add');
    expect(nameDialogKey({ mode: 'edit', row: { id: 7 } })).toBe('edit-7');
  });
});
