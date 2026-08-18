/** Inline form error — the plate rejection sits beside the field, everything
 *  else sits above the submit button. */
export default function ErrorBox({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  return (
    <p
      role="alert"
      className={`rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700${
        className ? ` ${className}` : ''
      }`}
    >
      {message}
    </p>
  );
}
