'use client';

import { useState } from 'react';
import Combobox from '@/components/ui/form/Combobox';
import { useCustomerOptions } from '@/components/ui/form/lookups';
import { customerCodeOptions } from './followUpForm';

interface CustomerCodeFieldProps {
  id: string;
  value: string;
  onChange: (code: string) => void;
}

/** Customer picker that stores the customer code (search by name or code). */
export default function CustomerCodeField({ id, value, onChange }: CustomerCodeFieldProps) {
  const [query, setQuery] = useState('');
  const lookup = useCustomerOptions(query);
  return (
    <Combobox
      id={id}
      label="Customer"
      value={value}
      onChange={(v) => onChange(v)}
      options={customerCodeOptions(lookup.options)}
      loading={lookup.loading}
      loadError={lookup.loadError}
      onQueryChange={setQuery}
      noun="customers"
      allowFreeText
      placeholder="Optional"
    />
  );
}
