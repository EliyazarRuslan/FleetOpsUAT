import { useState } from 'react';
import type { ChargeStatus } from './types';

/** List filters for the Customer Charges page — five inputs + clear/any-set. */
export function useChargeFilters() {
  const [status, setStatus] = useState<ChargeStatus | ''>('');
  const [category, setCategory] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const hasFilters = Boolean(status || category || customerCode || from || to);

  const clear = () => {
    setStatus('');
    setCategory('');
    setCustomerCode('');
    setFrom('');
    setTo('');
  };

  return {
    status,
    category,
    customerCode,
    from,
    to,
    setStatus,
    setCategory,
    setCustomerCode,
    setFrom,
    setTo,
    hasFilters,
    clear,
  };
}

export type ChargeFilters = ReturnType<typeof useChargeFilters>;
