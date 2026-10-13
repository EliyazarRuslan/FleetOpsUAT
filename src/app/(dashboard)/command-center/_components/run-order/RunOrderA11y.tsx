'use client';

interface RunOrderA11yProps {
  /** null when the list offers no run order. */
  api: { helpId: string; announcement: string } | null;
}

/** Screen-reader instructions for a list's grips plus the polite move announcer. */
export default function RunOrderA11y({ api }: RunOrderA11yProps) {
  if (!api) return null;
  return (
    <>
      <p id={api.helpId} className="sr-only">
        Run order. Press Space or Enter on a grip to pick up a job, the arrow keys to move it, Space or Enter to drop it, or Escape to cancel.
      </p>
      <p role="status" className="sr-only">{api.announcement}</p>
    </>
  );
}
