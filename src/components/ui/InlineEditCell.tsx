'use client';

import { useState, useRef, useEffect, useCallback } from 'react';

interface BaseProps {
  value: string;
  onSave: (newValue: string) => void;
  isLoading?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

interface TextProps extends BaseProps {
  mode: 'text';
}

interface SelectProps extends BaseProps {
  mode: 'select';
  options: { value: string; label: string }[];
}

interface DateProps extends BaseProps {
  mode: 'date';
}

type InlineEditCellProps = TextProps | SelectProps | DateProps;

export default function InlineEditCell(props: InlineEditCellProps) {
  const { value, onSave, isLoading, disabled, className = '', placeholder } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      if (inputRef.current instanceof HTMLInputElement) {
        inputRef.current.select();
      }
    }
  }, [editing]);

  const save = useCallback(() => {
    if (draft !== value) {
      onSave(draft);
    }
    setEditing(false);
  }, [draft, value, onSave]);

  const cancel = useCallback(() => {
    setDraft(value);
    setEditing(false);
  }, [value]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') save();
      if (e.key === 'Escape') cancel();
    },
    [save, cancel],
  );

  if (isLoading) {
    return (
      <span className="inline-flex items-center gap-1.5 text-neutral-400">
        <span className="h-3 w-3 animate-spin rounded-full border border-neutral-300 border-t-transparent" />
      </span>
    );
  }

  if (disabled || (!editing && props.mode !== 'select')) {
    if (disabled) {
      return <span className={`${className} ${!value ? 'text-neutral-300' : ''}`}>{value || '—'}</span>;
    }
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Edit ${placeholder ?? 'value'}: ${value || 'empty'}`}
        className={`text-left rounded px-1 py-0.5 transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-charcoal ${className} ${!value ? 'text-neutral-300' : ''}`}
      >
        {value || placeholder || '—'}
      </button>
    );
  }

  if (props.mode === 'select') {
    return (
      <select
        ref={inputRef as React.RefObject<HTMLSelectElement>}
        value={value}
        onChange={(e) => {
          onSave(e.target.value);
        }}
        disabled={disabled}
        className={`min-h-11 lg:h-7 rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-charcoal focus:border-charcoal focus:outline-none ${className}`}
      >
        {props.options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  if (props.mode === 'date') {
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        type="date"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={handleKeyDown}
        className={`min-h-11 lg:h-7 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-charcoal focus:border-charcoal focus:outline-none ${className}`}
      />
    );
  }

  // Text mode
  return (
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      type="text"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      className={`min-h-11 lg:h-7 w-full rounded-lg border border-neutral-200 bg-white px-2 text-xs text-charcoal focus:border-charcoal focus:outline-none ${className}`}
    />
  );
}
