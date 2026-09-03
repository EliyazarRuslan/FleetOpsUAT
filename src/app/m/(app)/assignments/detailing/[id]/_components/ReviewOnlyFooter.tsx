/** Review only — no Save / Start Job. The lead reads the job and calls the
 *  customer from the tappable contact number; work starts from the job
 *  card's Proceeding (or after assigning it). */
export default function ReviewOnlyFooter() {
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      <output className="chip-info flex min-h-[48px] w-full items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-medium">
        Review only — nothing starts. Tap the contact number to call the customer.
      </output>
    </div>
  );
}
