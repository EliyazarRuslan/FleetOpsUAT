'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';

interface EmailSettings {
  enabled: boolean;
  transport: string;
  transportConfigured: boolean;
  fromAddress: string | null;
  replyTo: string | null;
  smtp: {
    host: string | null;
    port: string | null;
    user: string | null;
    secure: boolean;
    passwordConfigured: boolean;
  };
}

interface EmailSettingsResponse {
  success: boolean;
  data?: EmailSettings;
  error?: string;
}

/** Small label + value stack used inside the config cards. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-section text-neutral-400">{label}</p>
      <div className="text-sm text-ink">{children}</div>
    </div>
  );
}

/** Green dot + label for "Configured" / boolean states. */
function StatusValue({ ok, label }: { ok: boolean; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${ok ? 'text-[var(--status-success-fg)]' : 'text-neutral-500'}`}>
      <span className={`size-1.5 rounded-full ${ok ? 'bg-emerald-500' : 'bg-neutral-300'}`} aria-hidden />
      {label ?? (ok ? 'Configured' : 'Not configured')}
    </span>
  );
}

/** Card header: eyebrow + title + description, matching SystemSection rhythm. */
function CardHead({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-section text-neutral-400">{eyebrow}</p>
      <h3 className="mt-0.5 text-base font-semibold text-ink">{title}</h3>
      <p className="mt-1 text-xs text-neutral-500">{description}</p>
    </div>
  );
}

/**
 * Read-only outbound mailer configuration (Settings → Email Settings).
 * Sensitive values stay server-side — only "Configured" flags are shown.
 */
export default function EmailSettingsSection() {
  const { data, isLoading, isError } = useQuery<EmailSettingsResponse>({
    queryKey: ['settings', 'email'],
    queryFn: async () => {
      const res = await fetch('/api/settings/email');
      if (!res.ok) throw new Error('Failed to load email settings');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const cfg = data?.data;

  const [testTo, setTestTo] = useState('');
  const testMutation = useMutation<{ success: boolean; error?: string }, Error, string>({
    mutationFn: async (to: string) => {
      const res = await fetch('/api/settings/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to send test email');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to send test email');
      return json;
    },
    onSuccess: () => toast.success(`Test email sent to ${testTo}`),
    onError: (err) => toast.error(err.message),
  });

  return (
    <SettingsSection
      eyebrow="Administration"
      title="Email Settings"
      description="Outbound mailer configuration for FleetOps. Sensitive values are managed via server environment variables."
    >
      {isLoading && <p className="text-sm text-neutral-500">Loading mailer status…</p>}
      {isError && <p className="text-sm text-[var(--status-danger-fg)]">Failed to load email settings.</p>}

      {cfg && (
        <div className="space-y-4">
          {/* Mailer status */}
          <div className="card p-6">
            <div className="flex items-start justify-between gap-4">
              <CardHead
                eyebrow="Admin"
                title="Mailer Status"
                description="Current outbound transport and sender identity exposed by the server runtime."
              />
              <span className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-surface-raised px-3 py-1.5 text-sm shrink-0">
                <span className="text-xs font-semibold uppercase tracking-section text-neutral-400">State</span>
                <StatusValue ok={cfg.enabled} label={cfg.enabled ? 'Enabled' : 'Disabled'} />
              </span>
            </div>
            <div className="mt-5 grid gap-5 border-t border-neutral-100 pt-5 sm:grid-cols-2">
              <Field label="Transport">{cfg.transport}</Field>
              <Field label="Transport Configured">
                <StatusValue ok={cfg.transportConfigured} />
              </Field>
              <Field label="From Address">{cfg.fromAddress ?? '—'}</Field>
              <Field label="Reply-To">{cfg.replyTo ?? '—'}</Field>
            </div>
          </div>

          {/* SMTP transport */}
          <div className="card p-6">
            <CardHead
              eyebrow="Transport"
              title="SMTP"
              description="Server-side SMTP settings currently available to the outbound mailer."
            />
            <div className="mt-5 grid gap-5 border-t border-neutral-100 pt-5 sm:grid-cols-2">
              <Field label="Host">
                <span className="font-mono text-xs">{cfg.smtp.host ?? '—'}</span>
              </Field>
              <Field label="Port">{cfg.smtp.port ?? '—'}</Field>
              <Field label="User">{cfg.smtp.user ?? '—'}</Field>
              <Field label="Secure (TLS)">{cfg.smtp.secure ? 'Yes' : 'No'}</Field>
              <Field label="Password">
                <StatusValue ok={cfg.smtp.passwordConfigured} />
              </Field>
            </div>
          </div>

          {/* Test send */}
          <div className="card p-6">
            <CardHead
              eyebrow="Diagnostics"
              title="Send test email"
              description="Sends a diagnostic message using the server-side mailer config to verify SMTP end-to-end."
            />
            <form
              className="mt-5 flex flex-col gap-3 border-t border-neutral-100 pt-5 sm:flex-row sm:items-center"
              onSubmit={(e) => {
                e.preventDefault();
                if (testTo.trim()) testMutation.mutate(testTo.trim());
              }}
            >
              <input
                type="email"
                required
                aria-label="Test recipient email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="recipient@example.com"
                disabled={!cfg.enabled || testMutation.isPending}
                className="flex-1 rounded-lg border border-neutral-200 bg-surface-raised px-3 py-2 text-sm text-ink placeholder:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:bg-neutral-50"
              />
              <button
                type="submit"
                disabled={!cfg.enabled || testMutation.isPending}
                className="shrink-0 rounded-lg bg-inverse px-4 py-2 text-sm font-medium text-on-inverse transition-colors hover:bg-inverse/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {testMutation.isPending ? 'Sending…' : 'Send test email'}
              </button>
            </form>
            {!cfg.enabled && (
              <p className="mt-2 text-xs text-neutral-500">
                Mailer must be fully configured (host, user, and password) before test sends are allowed.
              </p>
            )}
          </div>

          {/* Operational note */}
          <div className="card p-6">
            <CardHead
              eyebrow="Operational Note"
              title="Environment-managed"
              description="Sensitive credentials remain server-side and are intentionally not exposed here."
            />
            <p className="mt-5 border-t border-neutral-100 pt-5 text-sm text-neutral-600">
              Sensitive values (client secret, SMTP password) are managed via server environment
              variables and cannot be edited from the admin UI.
            </p>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
