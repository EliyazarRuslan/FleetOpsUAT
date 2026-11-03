'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField, DateTimeField } from '@/components/ui/form/DateField';
import type { CreateFieldDef } from './createFields';

interface CreateFieldControlProps {
  field: CreateFieldDef;
  idPrefix: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}

/** One control of the field-driven create modal, picked by `field.type`. */
export default function CreateFieldControl({ field: f, idPrefix, value, error, onChange }: CreateFieldControlProps) {
  const id = `${idPrefix}-${f.key}`;
  const common = { id, label: f.label, required: f.required };
  switch (f.type) {
    case 'select':
      return (
        <Select {...common} unit={f.unit} value={value} onChange={(e) => onChange(e.target.value)} options={f.options ?? []} placeholder={f.placeholder} selectSize="sm" />
      );
    case 'lookup':
      return (
        <LookupCombobox
          {...common}
          kind={f.lookup ?? 'customer'}
          value={value}
          onChange={(v) => onChange(v)}
          allowFreeText={f.allowFreeText}
          placeholder={f.placeholder}
          hint={f.hint}
          error={error}
        />
      );
    case 'date':
      return <DateField {...common} value={value} onChange={onChange} hint={f.hint} error={error} />;
    case 'datetime':
      return <DateTimeField {...common} value={value} onChange={onChange} hint={f.hint} error={error} />;
    default:
      return (
        <Input
          {...common}
          unit={f.unit}
          type={f.type === 'number' ? 'number' : 'text'}
          placeholder={f.placeholder}
          hint={f.hint}
          error={error}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputSize="sm"
        />
      );
  }
}
