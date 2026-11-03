/**
 * Band heading for a category group: a "Category" eyebrow, the name and the
 * count. The eyebrow keeps a band called "Available" or "Staff" from reading
 * as a status — statuses are always coloured pills, categories never are.
 */
export default function CategoryBandLabel({ name, count, noun = 'Category' }: { name: string; count: number; noun?: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="text-xs font-medium text-neutral-500">{noun}</span>
      <span className="group-band-label">{name}</span>
      <span className="group-band-count">{count}</span>
    </span>
  );
}
