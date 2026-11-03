'use client';

import Combobox from '@/components/ui/form/Combobox';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { namesToOptions, useCceOptions } from '@/components/ui/form/lookups';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';

interface LookupEditCellProps {
  /** `customer` = Settings customer master; `pic` = CCE names (Job PIC stores a name). */
  list: 'customer' | 'pic';
  value: string;
  jobId: string;
  field: string;
  onSave: (id: string, key: string, val: string) => void;
  disabled?: boolean;
}

/** Job PIC holds a person's name, so the CCE list offers names as values. */
function PicCombobox({ id, value, label, onPick, disabled }: { id: string; value: string; label: string; onPick: (v: string) => void; disabled: boolean }) {
  const cce = useCceOptions();
  return (
    <Combobox
      id={id}
      aria-label={label}
      noun="CCEs"
      options={namesToOptions(cce.options.map((o) => o.label))}
      loading={cce.loading}
      loadError={cce.loadError}
      allowFreeText
      value={value}
      onChange={onPick}
      disabled={disabled}
      placeholder="Search CCE"
    />
  );
}

/**
 * Detail-panel field backed by a master list: pick from the list; each pick
 * saves straight away, exactly like an EditCell commit. Customer/company
 * refuse off-list text (a legacy value stays shown until a list value is
 * picked); Job PIC still accepts an explicit off-list name via "Use 'x'".
 */
export default function LookupEditCell({ list, value, jobId, field, onSave, disabled = false }: LookupEditCellProps) {
  const id = `lookup-${field}-${jobId}`;
  const label = disabled ? readOnlyFieldLabel(field) : editFieldLabel(field);
  const onPick = (next: string) => {
    if (next.trim() !== value.trim()) onSave(jobId, field, next.trim());
  };
  if (list === 'pic') return <PicCombobox id={id} value={value} label={label} onPick={onPick} disabled={disabled} />;
  return (
    <LookupCombobox
      kind="customer"
      id={id}
      aria-label={label}
      pickNoun={field === 'company' ? 'company' : undefined}
      value={value}
      onChange={onPick}
      disabled={disabled}
      placeholder="Search customer"
    />
  );
}
