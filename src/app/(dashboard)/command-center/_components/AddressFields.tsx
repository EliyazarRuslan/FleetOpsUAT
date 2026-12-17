'use client';

import { useEffect, useRef, useState } from 'react';

interface AddressSuggestion {
  address: string;
  postal: string;
}

interface AddressFieldsProps {
  /** Unique prefix for input ids (e.g. "cj" / "ej"). */
  idPrefix: string;
  address: string;
  onAddressChange: (address: string) => void;
  inputCls: string;
  labelCls: string;
}

/**
 * Postal Code + Address pair with Singapore-only autosuggest (OneMap, via
 * /api/onemap/search). A 6-digit postal code or typed address text pulls
 * suggestions; picking one fills the address (postal included — OneMap
 * addresses end in "SINGAPORE <postal>").
 */
export default function AddressFields({ idPrefix, address, onAddressChange, inputCls, labelCls }: AddressFieldsProps) {
  const [postal, setPostal] = useState('');
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  // Only user typing triggers a search — programmatic fills (picking a
  // suggestion) must not re-open the dropdown.
  const queryRef = useRef('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  function search(q: string) {
    queryRef.current = q;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.trim().length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/onemap/search?q=${encodeURIComponent(q.trim())}`);
        if (!res.ok) throw new Error('Address search failed');
        const json = (await res.json()) as { success: boolean; data?: AddressSuggestion[] };
        // Stale response guard — the query moved on while this was in flight.
        if (queryRef.current !== q) return;
        setSuggestions(json.success ? json.data ?? [] : []);
        setOpen(true);
      } catch {
        setSuggestions([]);
        setOpen(false);
      } finally {
        setSearching(false);
      }
    }, 300);
  }

  function pick(sugg: AddressSuggestion) {
    onAddressChange(sugg.address);
    if (sugg.postal) setPostal(sugg.postal);
    setSuggestions([]);
    setOpen(false);
  }

  return (
    <>
      <div>
        <label className={labelCls} htmlFor={`${idPrefix}-postalCode`}>Postal code</label>
        <input
          id={`${idPrefix}-postalCode`}
          value={postal}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
            setPostal(digits);
            if (digits.length === 6) search(digits);
          }}
          inputMode="numeric"
          placeholder="e.g. 608831"
          className={inputCls}
        />
      </div>
      <div className="relative sm:col-span-2">
        <label className={labelCls} htmlFor={`${idPrefix}-address`}>Address</label>
        <input
          id={`${idPrefix}-address`}
          value={address}
          onChange={(e) => {
            onAddressChange(e.target.value);
            search(e.target.value);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
          placeholder="Singapore address — type or enter postal code"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${idPrefix}-address-suggestions`}
          className={inputCls}
        />
        {searching && <p className="mt-1 text-xs text-neutral-500">Searching addresses…</p>}
        {open && suggestions.length > 0 && (
          <ul
            id={`${idPrefix}-address-suggestions`}
            role="listbox"
            aria-label="Address suggestions"
            // flat-allow: floating suggestions popover
            className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-surface-raised py-1 shadow-lg"
          >
            {suggestions.map((sugg) => (
              <li key={`${sugg.postal}-${sugg.address}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(sugg)}
                  className="interactive block w-full px-3 py-2 text-left text-xs text-neutral-700 hover:bg-[var(--color-primary)]/10"
                >
                  {sugg.address}
                </button>
              </li>
            ))}
          </ul>
        )}
        {open && !searching && suggestions.length === 0 && (
          <p className="mt-1 text-xs text-neutral-500">No Singapore address found.</p>
        )}
      </div>
    </>
  );
}
