'use client';

import { FieldShell } from '../form/LockedAdornment';
import { NATIVE_FIELD_CLS } from '../form/controlStyles';
import { FOCUS_RING } from '../controlStates';
import { useId, type ReactNode } from 'react';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { fieldLabel } from '@/lib/format/fieldLabel';
import CaseEditBar from './CaseEditBar';
import { isEmptyValue, type CaseField } from './caseFields';
import type { CaseEditApi } from './useCaseEdit';

interface CaseSectionProps {
  title: string;
  fields?: readonly CaseField[];
  /** Edit state from useCaseEdit. Without it the section is read-only. */
  edit?: CaseEditApi;
  /** Show the Edit button (the caller's permission check). Defaults to true when `edit` is set. */
  canEdit?: boolean;
  /** Grid columns at sm and up. */
  columns?: 2 | 3;
  /** Free content under the field grid (controls, sub-panels). */
  children?: ReactNode;
  className?: string;
}

const INPUT_CLS = cn(
  'w-full rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm text-ink',
  FOCUS_RING,
  NATIVE_FIELD_CLS,
  'kit-case-field enabled:mt-1',
);

function FieldEditor({ field, edit }: { field: CaseField; edit: CaseEditApi }) {
  const id = useId();
  const label = field.label ?? fieldLabel(field.key);
  const value = edit.draft[field.key] ?? '';
  const onChange = (next: string) => edit.set(field.key, next);
  if (field.edit?.render) {
    return (
      <div className={cn('min-w-0', field.wide && 'col-span-full')}>
        {field.edit.render({ id, label, value, onChange, disabled: edit.saving })}
      </div>
    );
  }
  return (
    // Keep the inline label and field in the same intrinsic sizing context.
    <div className={cn('min-w-0 [&>[data-locked]]:inline-flex [&>[data-locked]]:mt-1', field.wide && 'col-span-full')}>
      <label htmlFor={id} className="label-th">{label}</label>
      <FieldShell locked={edit.saving} multiline={field.edit?.kind === 'textarea'}>
        {field.edit?.kind === 'textarea' ? (
          <textarea id={id} value={value} rows={3} onChange={(e) => onChange(e.target.value)} disabled={edit.saving} className={cn(INPUT_CLS, 'py-2')} />
        ) : (
          <input id={id} type={field.edit?.kind ?? 'text'} value={value} onChange={(e) => onChange(e.target.value)} disabled={edit.saving} className={cn(INPUT_CLS, 'h-9')} />
        )}
      </FieldShell>
    </div>
  );
}

function FieldView({ field, edit }: { field: CaseField; edit?: CaseEditApi }) {
  const shown = edit && typeof field.value === 'string' ? edit.display(field.key, field.value) : field.value;
  if (isEmptyValue(shown)) return null;
  return (
    <div className={cn('min-w-0', field.wide && 'col-span-full')}>
      <dt className="label-th">{field.label ?? fieldLabel(field.key)}</dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{shown}</dd>
    </div>
  );
}

function SectionHeading({ id, title, showEdit, onEdit }: { id: string; title: string; showEdit: boolean; onEdit: () => void }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 id={id} className="section-title">{title}</h3>
      {showEdit && (
        <Button variant="command" size="compact" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()} details`}>
          Edit
        </Button>
      )}
    </div>
  );
}

/**
 * One titled block of a case detail: a label/value grid that hides empty
 * fields. Read-only by default; with `edit` (useCaseEdit) an Edit button turns
 * the fields that carry `edit` into inputs with a Save / Cancel bar.
 */
export default function CaseSection({ title, fields = [], edit, canEdit = true, columns = 2, children, className }: CaseSectionProps) {
  const headingId = useId();
  const editing = Boolean(edit?.editing);
  const hasEditable = fields.some((f) => f.edit);
  const visible = editing ? fields : fields.filter((f) => !isEmptyValue(edit && typeof f.value === 'string' ? edit.display(f.key, f.value) : f.value));
  return (
    <section className={className} aria-labelledby={headingId}>
      <SectionHeading id={headingId} title={title} showEdit={Boolean(edit) && canEdit && hasEditable && !editing} onEdit={() => edit?.start()} />
      {visible.length > 0 && (
        <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 min-[420px]:grid-cols-2', columns === 3 && 'sm:grid-cols-3')}>
          {visible.map((f) =>
            editing && f.edit && edit ? <FieldEditor key={f.key} field={f} edit={edit} /> : <FieldView key={f.key} field={f} edit={edit} />,
          )}
        </dl>
      )}
      {editing && edit && <CaseEditBar edit={edit} sectionTitle={title} />}
      {children && <div className={cn(visible.length > 0 && 'mt-3')}>{children}</div>}
    </section>
  );
}
