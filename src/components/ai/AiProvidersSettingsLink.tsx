import Link from 'next/link';

/** Settings deep link (`?section=` is read by the Settings page on mount). */
const AI_PROVIDERS_SETTINGS_HREF = '/settings?section=ai-providers';

/**
 * Shown under an "AI not configured" error only when the server says this user
 * can manage AI providers (`canConfigure`). Inherits the surrounding text colour.
 */
export default function AiProvidersSettingsLink({ className = '' }: { className?: string }) {
  return (
    <Link
      href={AI_PROVIDERS_SETTINGS_HREF}
      className={`interactive inline-flex items-center gap-1 rounded-sm font-semibold underline underline-offset-2 hover:no-underline ${className}`}
    >
      Open AI Providers settings
      <span aria-hidden="true">→</span>
    </Link>
  );
}
