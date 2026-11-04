import Button from '@/components/ui/Button';

/** Sticky footer that slides up while the draft diverges from the saved row. */
export default function SaveBar({
  canSave,
  isPending,
  onCancel,
  onSave,
}: {
  canSave: boolean;
  isPending: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="animate-slide-up fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-warm-border)] bg-surface-raised/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-surface-raised/85">
      <div className="mx-auto flex max-w-6xl items-center justify-end gap-2">
        <Button variant="command" size="sm" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
        <Button size="sm" loading={isPending} disabled={!canSave} onClick={onSave}>
          Save Changes
        </Button>
      </div>
    </div>
  );
}
