'use client';

import { useEffect, useRef, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';

interface CustomerSuggestion {
  id: number;
  code: string | null;
  name: string;
}

interface RentalAssignModalProps {
  vehicleNumber: string;
  initialCustomer: string;
  isPending: boolean;
  onConfirm: (customer: string) => void;
  onClose: () => void;
}

/**
 * Assign an IDLE vehicle to a customer → adds it to the Rental backlog in
 * Command Center. Built on the accessible Dialog primitive.
 *
 * The customer field is a typeahead over fc_customers (name/code LIKE match);
 * free text is still accepted for customers not in the master.
 */
export default function RentalAssignModal({
  vehicleNumber,
  initialCustomer,
  isPending,
  onConfirm,
  onClose,
}: RentalAssignModalProps) {
  const [customer, setCustomer] = useState(initialCustomer);
  const [suggestions, setSuggestions] = useState<CustomerSuggestion[]>([]);
  const [showList, setShowList] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const skipNextFetch = useRef(false);
  const canSubmit = customer.trim().length > 0 && !isPending;

  useEffect(() => {
    if (skipNextFetch.current) {
      skipNextFetch.current = false;
      return;
    }
    const q = customer.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/customers?q=${encodeURIComponent(q)}&limit=10`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (json?.success && Array.isArray(json.data)) {
          setSuggestions(json.data);
          setShowList(json.data.length > 0);
          setActiveIndex(-1);
        }
      } catch {
        // Typeahead is best-effort; free text remains valid.
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [customer]);

  function pick(s: CustomerSuggestion) {
    skipNextFetch.current = true;
    setCustomer(s.name);
    setSuggestions([]);
    setShowList(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (showList && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
        return;
      }
      if (e.key === 'Escape') {
        setShowList(false);
        setActiveIndex(-1);
        return;
      }
      if (e.key === 'Enter' && activeIndex >= 0) {
        e.preventDefault();
        pick(suggestions[activeIndex]);
        return;
      }
    }
    if (e.key === 'Enter' && canSubmit) onConfirm(customer);
  }

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel={`Rental — ${vehicleNumber}`}
      header={<h3 className="text-sm font-semibold text-ink">Rental — {vehicleNumber}</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!canSubmit}
            loading={isPending}
            onClick={() => onConfirm(customer)}
            className="border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-fg)] hover:bg-[var(--status-info-border)]"
          >
            Assign &amp; Dispatch
          </Button>
        </div>
      }
    >
      <div className="px-6 py-4">
        <p className="text-xs text-neutral-500">
          Assign this vehicle to a customer. It is added to the Rental backlog in Command Center.
        </p>
        <div className="mt-3 text-xs font-medium text-neutral-600">
          <label htmlFor="rental-customer-input" className="block">
            Customer
          </label>
          <div className="relative">
            <input
              id="rental-customer-input"
              type="text"
              value={customer}
              onChange={(e) => {
                const next = e.target.value;
                setCustomer(next);
                if (next.trim().length < 2) {
                  setSuggestions([]);
                  setShowList(false);
                  setActiveIndex(-1);
                }
              }}
              onKeyDown={handleKeyDown}
              onBlur={() => setTimeout(() => setShowList(false), 150)}
              onFocus={() => suggestions.length > 0 && setShowList(true)}
              placeholder="Search customer name or code"
              role="combobox"
              aria-expanded={showList}
              aria-controls="rental-customer-listbox"
              aria-autocomplete="list"
              className="mt-1 block w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm focus:border-ink focus:outline-none"
            />
            {showList && (
              <ul
                id="rental-customer-listbox"
                role="listbox"
                className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-neutral-200 bg-surface-raised py-1 shadow-lg shadow-neutral-900/[0.08]"
              >
                {suggestions.map((s, i) => (
                  <li
                    key={s.id}
                    role="option"
                    aria-selected={i === activeIndex}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(s);
                    }}
                    className={`block w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-neutral-50 ${
                      i === activeIndex ? 'bg-neutral-50' : ''
                    }`}
                  >
                    <span className="font-medium text-ink">{s.name}</span>
                    {s.code && (
                      <span className="ml-2 text-xs text-neutral-400">{s.code}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
