'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Field from '@/components/ui/Field';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import ProbeResultPanel from './ProbeResultPanel';
import { AiProvidersApiError, saveProvider } from './useAiProviders';
import {
  DEFAULT_ENDPOINT_HINT,
  PROVIDER_TYPE_OPTIONS,
  type AiProviderType,
  type AiProviderView,
  type ProbeResultView,
} from './types';

interface ProviderDialogProps {
  /** null = add a new provider. */
  provider: AiProviderView | null;
  allowedHosts: string[];
  onClose: () => void;
  onSaved: () => void;
}

const INPUT_CLASS =
  'dashboard-control interactive h-9 w-full rounded-md border border-neutral-200 bg-surface-raised px-3 text-sm text-ink placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';

type Failure = { message: string; test: ProbeResultView | null };

interface FormRulesInput {
  provider: AiProviderView | null;
  type: AiProviderType;
  name: string;
  endpoint: string;
  apiKey: string;
  modelId: string;
  saving: boolean;
}

/** Which fields are required right now, and whether the form may submit. */
function formRules({ provider, type, name, endpoint, apiKey, modelId, saving }: FormRulesInput) {
  // Client-side hint only; the server enforces the same rule on the normalised endpoint.
  const effectiveEndpoint = endpoint.trim().replace(/\/+$/, '') || (type === 'openai_compatible' ? '' : DEFAULT_ENDPOINT_HINT[type]);
  const connectionChanged = provider !== null && (type !== provider.type || effectiveEndpoint !== provider.endpoint);
  const keyRequired = provider === null || connectionChanged;
  const endpointRequired = type === 'openai_compatible';
  const canSubmit =
    !saving && name.trim() !== '' && modelId.trim() !== '' && (!keyRequired || apiKey.trim() !== '') && (!endpointRequired || endpoint.trim() !== '');
  let keyHelp = 'Leave blank to keep the saved key.';
  if (keyRequired) keyHelp = connectionChanged ? 'Endpoint changed, re-enter the API key.' : 'Stored encrypted; it is never shown again.';
  return { connectionChanged, keyRequired, endpointRequired, canSubmit, keyHelp };
}

function FailurePanel({ failure }: { failure: Failure }) {
  return (
    <div className="space-y-2" aria-live="polite">
      <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{failure.message}</p>
      {failure.test && <ProbeResultPanel test={failure.test} />}
    </div>
  );
}

/**
 * Add/Edit dialog. "Test and save" runs the live synthetic probe on the
 * server; nothing is stored unless it passes. The key lives only in this
 * component's state: it is never cached, and the dialog unmounts on close.
 */
export default function ProviderDialog({ provider, allowedHosts, onClose, onSaved }: ProviderDialogProps) {
  const ids = useId();
  const [type, setType] = useState<AiProviderType>(provider?.type ?? 'openai');
  const [name, setName] = useState(provider?.name ?? '');
  const [endpoint, setEndpoint] = useState(provider?.endpoint ?? '');
  const [apiKey, setApiKey] = useState('');
  const [modelId, setModelId] = useState(provider?.modelId ?? '');
  const [displayAlias, setDisplayAlias] = useState(provider?.displayAlias ?? '');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const editing = provider !== null;
  const { connectionChanged, keyRequired, endpointRequired, canSubmit, keyHelp } =
    formRules({ provider, type, name, endpoint, apiKey, modelId, saving });

  const close = () => {
    setApiKey('');
    onClose();
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setFailure(null);
    try {
      const { test } = await saveProvider(
        { name: name.trim(), type, endpoint: endpoint.trim(), apiKey: apiKey.trim(), modelId: modelId.trim(), displayAlias: displayAlias.trim() },
        provider,
      );
      setApiKey('');
      toast.success(test.message, 5000);
      onSaved();
    } catch (err) {
      const apiErr = err instanceof AiProvidersApiError ? err : null;
      setFailure({ message: apiErr?.message ?? 'Could not save the provider.', test: apiErr?.test ?? null });
    } finally {
      setSaving(false);
    }
  }

  const titleId = `${ids}-title`;
  const formId = `${ids}-form`;

  return (
    <Dialog
      isOpen
      onClose={close}
      size="md"
      ariaLabelledBy={titleId}
      blockBackdropClose
      header={
        <div>
          <p className="label-eyebrow">AI provider</p>
          <h2 id={titleId} className="mt-0.5 text-base font-semibold text-ink">{editing ? `Edit "${provider.name}"` : 'Add provider'}</h2>
        </div>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="command" onClick={close} disabled={saving}>Cancel</Button>
          <Button type="submit" form={formId} loading={saving} disabled={!canSubmit}>
            {saving ? 'Testing…' : 'Test and save'}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4 px-6 py-5" autoComplete="off" noValidate>
        <Field label="Type" htmlFor={`${ids}-type`} required>
          <Select
            id={`${ids}-type`}
            aria-label="Provider type"
            value={type}
            options={PROVIDER_TYPE_OPTIONS}
            onChange={(e) => setType(e.target.value as AiProviderType)}
          />
        </Field>
        <Field label="Name" htmlFor={`${ids}-name`} required hint="Shown in Settings and in chat error messages.">
          <input id={`${ids}-name`} className={INPUT_CLASS} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field
          label="Endpoint"
          htmlFor={`${ids}-endpoint`}
          required={endpointRequired}
          hint={`${endpointRequired ? 'Required. ' : 'Blank uses the default. '}Approved hosts: ${allowedHosts.join(', ') || 'none'}.`}
        >
          <input
            id={`${ids}-endpoint`}
            className={`${INPUT_CLASS} font-mono`}
            value={endpoint}
            maxLength={400}
            inputMode="url"
            placeholder={DEFAULT_ENDPOINT_HINT[type]}
            onChange={(e) => setEndpoint(e.target.value)}
          />
        </Field>
        <Field label="API key" htmlFor={`${ids}-key`} required={keyRequired} hint={keyHelp}>
          <input
            id={`${ids}-key`}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            className={`${INPUT_CLASS} font-mono`}
            value={apiKey}
            maxLength={500}
            placeholder={editing && !connectionChanged ? `Unchanged (${provider.keyHint})` : ''}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        <Field label="Model ID" htmlFor={`${ids}-model`} required>
          <input id={`${ids}-model`} className={`${INPUT_CLASS} font-mono`} value={modelId} maxLength={200} onChange={(e) => setModelId(e.target.value)} />
        </Field>
        <Field label="Display alias" htmlFor={`${ids}-alias`} hint="Optional friendly model name for Settings.">
          <input id={`${ids}-alias`} className={INPUT_CLASS} value={displayAlias} maxLength={100} onChange={(e) => setDisplayAlias(e.target.value)} />
        </Field>

        {failure && <FailurePanel failure={failure} />}
      </form>
    </Dialog>
  );
}
