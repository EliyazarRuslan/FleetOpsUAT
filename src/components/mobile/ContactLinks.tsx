import { splitContacts, telHref } from '@/lib/contacts';

const CALL_BTN =
  'flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--color-charcoal)] px-3.5 text-sm font-semibold text-white transition-transform duration-200 active:scale-[0.98]';

function PhoneIcon() {
  return (
    <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

/** One tap-to-call button per stored contact number; empty-state when none. */
export default function ContactLinks({ value, emptyText = 'No contact number' }: { value: string | null | undefined; emptyText?: string }) {
  const numbers = splitContacts(value);
  if (numbers.length === 0) {
    return (
      <div className="flex h-11 w-full items-center rounded-md border border-neutral-200 bg-neutral-50 px-3.5 text-sm text-neutral-400">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {numbers.map((n) => (
        <a key={n} href={telHref(n)} className={CALL_BTN} aria-label={`Call ${n}`}>
          <PhoneIcon />
          {n}
        </a>
      ))}
    </div>
  );
}
