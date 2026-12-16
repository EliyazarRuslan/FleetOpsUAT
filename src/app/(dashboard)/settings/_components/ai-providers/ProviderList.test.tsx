// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ProviderList from './ProviderList';
import type { AiProviderView } from './types';

afterEach(cleanup);

const provider = (over: Partial<AiProviderView> = {}): AiProviderView => ({
  id: 'p1', name: 'Goldbell AI', type: 'openai_compatible', endpoint: 'https://gbai.example.com/api/v1', endpointHost: 'gbai.example.com',
  modelId: 'gb-large-2026-10', displayAlias: 'GB Large', keyHint: '…abcd', keyNeedsRotation: false, supportsTools: true, supportsStreaming: true,
  tokenParam: 'max_tokens', lastTestedAt: '2026-11-02T02:30:00Z', lastTestOk: true, lastTestMessage: 'Probe ok in 812 ms.', lastTestLatencyMs: 812,
  updatedAt: '2026-11-02T00:00:00Z', updatedBy: null, rowVersion: 'AAAAAAAAB9E=', usedBy: ['ops_assistant'],
  ...over,
});

const PROVIDERS = [
  provider(),
  provider({
    id: 'p2', name: 'OpenAI direct', type: 'openai', endpoint: 'https://api.example.net/v1', endpointHost: 'api.example.net',
    modelId: 'gpt-test', displayAlias: null, supportsTools: false, lastTestedAt: null, lastTestOk: null, lastTestMessage: null,
    lastTestLatencyMs: null, usedBy: [],
  }),
];

function renderList(over: Partial<React.ComponentProps<typeof ProviderList>> = {}) {
  const props = {
    providers: PROVIDERS, retestingId: null, canEdit: true,
    onRetest: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(),
    ...over,
  };
  render(<ProviderList {...props} />);
  return props;
}

const table = () => screen.getByRole('table', { name: 'AI providers' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
const cards = () => Array.from(screen.getByRole('list', { name: 'AI providers' }).querySelectorAll(':scope > li')) as HTMLElement[];

describe('ProviderList table', () => {
  it('has exactly one row per provider and no stray rows', () => {
    renderList();
    const rows = bodyRows();
    expect(rows).toHaveLength(PROVIDERS.length);
    rows.forEach((row, i) => {
      const [nameCell] = within(row).getAllByRole('cell');
      expect(nameCell.textContent).toContain(PROVIDERS[i].name);
    });
  });

  it('shows the CRM-style columns in order', () => {
    renderList();
    const headers = within(table()).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toEqual(['Name', 'Model', 'Key', 'Last test', 'Tools', 'Used by', 'Actions']);
    bodyRows().forEach((row) => expect(within(row).getAllByRole('cell')).toHaveLength(7));
  });

  it('fits the card: fixed layout, no horizontal scroll shell or expand column', () => {
    renderList();
    expect(table().className).toContain('table-fixed');
    expect(table().closest('.rt-scroll')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Expand row' })).toBeNull();
  });

  it('puts type and endpoint host under the name, with the full endpoint in a title', () => {
    renderList();
    const [nameCell] = within(bodyRows()[0]).getAllByRole('cell');
    const meta = within(nameCell).getByText('OpenAI-compatible · gbai.example.com');
    expect(meta.getAttribute('title')).toBe('OpenAI-compatible · https://gbai.example.com/api/v1');
    expect(meta.className).toContain('truncate');
  });

  it('shows the alias with the model id muted underneath, or just the model id', () => {
    renderList();
    const model1 = within(bodyRows()[0]).getAllByRole('cell')[1];
    expect(within(model1).getByText('GB Large')).toBeTruthy();
    expect(within(model1).getByText('gb-large-2026-10').className).toContain('text-neutral-500');
    const model2 = within(bodyRows()[1]).getAllByRole('cell')[1];
    expect(model2.textContent).toBe('gpt-test');
  });

  it('shows key hint, last test pill with date, tools Yes/No and Used by or —', () => {
    renderList();
    const [r1, r2] = bodyRows().map((r) => within(r).getAllByRole('cell'));
    expect(r1[2].textContent).toBe('…abcd');
    expect(r1[3].textContent).toContain('Passed');
    expect(r1[3].textContent).toMatch(/2 Nov 2026, 10:30/);
    expect(r2[3].textContent).toBe('Never tested');
    expect(r1[4].textContent).toBe('Yes');
    expect(r2[4].textContent).toBe('No');
    expect(r1[5].textContent).toBe('FleetOps tab');
    expect(r2[5].textContent).toBe('—');
  });

  it('keeps the last test message inside the row', () => {
    renderList();
    const testCell = within(bodyRows()[0]).getAllByRole('cell')[3];
    expect(within(testCell).getByText('Probe ok in 812 ms.')).toBeTruthy();
  });

  it('wires icon actions with aria-labels to the existing handlers', () => {
    const props = renderList();
    const row = bodyRows()[1];
    fireEvent.click(within(row).getByRole('button', { name: 'Edit OpenAI direct' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Retest OpenAI direct' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Delete OpenAI direct' }));
    expect(props.onEdit).toHaveBeenCalledWith(PROVIDERS[1]);
    expect(props.onRetest).toHaveBeenCalledWith(PROVIDERS[1]);
    expect(props.onDelete).toHaveBeenCalledWith(PROVIDERS[1]);
  });

  it('blocks deleting an assigned provider and explains why', () => {
    renderList();
    const del = within(bodyRows()[0]).getByRole('button', { name: 'Delete Goldbell AI' }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    const reason = document.getElementById(del.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toContain('Assigned to FleetOps tab. Reassign first.');
  });

  it('disables Edit without the secrets key and shows Retest as busy while retesting', () => {
    renderList({ canEdit: false, retestingId: 'p2' });
    const row = bodyRows()[1];
    expect((within(row).getByRole('button', { name: 'Edit OpenAI direct' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(row).getByRole('button', { name: 'Retest OpenAI direct' }).getAttribute('aria-busy')).toBe('true');
  });

  it('shows the empty state when there are no providers', () => {
    renderList({ providers: [] });
    expect(screen.getByText('No providers yet')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('ProviderList narrow layout', () => {
  it('renders one stacked card per provider, shown only when the card is too narrow for the table', () => {
    renderList();
    expect(cards()).toHaveLength(PROVIDERS.length);
    const list = screen.getByRole('list', { name: 'AI providers' });
    const tableShell = table().parentElement as HTMLElement;
    // Container query on the card: cards below the threshold, table at and above it.
    expect(list.className).toMatch(/@2xl:hidden/);
    expect(tableShell.className).toMatch(/\bhidden\b/);
    expect(tableShell.className).toMatch(/@2xl:block/);
  });

  it('carries every column and action in each card', () => {
    renderList();
    const card = cards()[0];
    const text = card.textContent ?? '';
    for (const label of ['Model', 'Key', 'Last test', 'Tools', 'Used by']) expect(text).toContain(label);
    expect(text).toContain('GB Large');
    expect(text).toContain('…abcd');
    expect(text).toContain('FleetOps tab');
    for (const action of ['Edit', 'Retest', 'Delete']) {
      expect(within(card).getByRole('button', { name: `${action} Goldbell AI` })).toBeTruthy();
    }
  });
});
