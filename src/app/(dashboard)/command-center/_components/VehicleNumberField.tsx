'use client';

import { useEffect, useRef, useState } from 'react';

interface PlateSuggestion {
  plate: string;
  model: string | null;
  customer: string | null;
}

interface VehicleNumberFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Fired when the user picks a suggestion (parent runs its fleet lookup). */
  onPick?: (plate: string) => void;
  onBlur?: (value: string) => void;
  inputCls: string;
  required?: boolean;
  placeholder?: string;
}

/**
 * Vehicle Number input with fleet-listing autosuggest — typing a plate
 * prefix (e.g. "SNV") lists matching fleet vehicles with model/customer;
 * picking one fills the field and triggers the parent's autofill lookup.
 */
export default function VehicleNumberField({ id, value, onChange, onPick, onBlur, inputCls, required, placeholder }: VehicleNumberFieldProps) {
  const [suggestions, setSuggestions] = useState<PlateSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const queryRef = useRef('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  function search(q: string) {
    queryRef.current = q;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.trim().length < 2) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/detailing/vehicle-suggest?q=${encodeURIComponent(q.trim())}`);
        if (!res.ok) throw new Error('Plate search failed');
        const json = (await res.json()) as { success: boolean; data?: PlateSuggestion[] };
        if (queryRef.current !== q) return; // stale response — query moved on
        setSuggestions(json.success ? json.data ?? [] : []);
        setOpen(true);
      } catch {
        setSuggestions([]);
        setOpen(false);
      }
    }, 250);
  }

  function pick(sugg: PlateSuggestion) {
    onChange(sugg.plate);
    setSuggestions([]);
    setOpen(false);
    onPick?.(sugg.plate);
  }

  return (
    <div className="relative">
      <input
        id={id}
        value={value}
        onChange={(e) => {
          const v = e.target.value.toUpperCase();
          onChange(v);
          search(v);
        }}
        onBlur={(e) => {
          setTimeout(() => setOpen(false), 150);
          onBlur?.(e.target.value);
        }}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-suggestions`}
        className={inputCls}
        required={required}
        aria-required={required || undefined}
      />
      {open && suggestions.length > 0 && (
        <ul
          id={`${id}-suggestions`}
          role="listbox"
          aria-label="Vehicle suggestions"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-surface-raised py-1 shadow-lg"
        >
          {suggestions.map((sugg) => (
            <li key={sugg.plate}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(sugg)}
                className="interactive flex w-full items-baseline gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--color-primary)]/10"
              >
                <span className="font-mono font-bold text-ink">{sugg.plate}</span>
                <span className="min-w-0 truncate text-neutral-500">
                  {[sugg.model, sugg.customer].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
