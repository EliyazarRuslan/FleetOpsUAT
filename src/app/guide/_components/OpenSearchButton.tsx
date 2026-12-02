'use client';

/** Opens the guide search: GuideSearch listens for Ctrl/⌘ K on window. */
export function OpenSearchButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
    >
      Search the guide
    </button>
  );
}
