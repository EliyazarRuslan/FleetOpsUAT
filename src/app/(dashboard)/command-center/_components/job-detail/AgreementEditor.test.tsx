// @vitest-environment jsdom
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AgreementEditor from './AgreementEditor';
import AgreementField from '../create-job/AgreementField';
import { useAgreementLookup } from '../../_lib/useAgreementLookup';
import type { DetailingJob } from '../../_lib/types';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const hit = { kind: 'found', agreementNo: 'N', status: 'ACTIVE', live: true };
const response = (data: unknown) => Response.json({ success: true, data });

function Form() {
  const [plate, setPlate] = useState('S1');
  const [value, set] = useState('');
  const lookup = useAgreementLookup(plate, value, set);
  return <>
    <AgreementField id="test" lookup={lookup} />
    <button type="button" onClick={() => { lookup.changePlate('S2'); setPlate('S2'); }}>Next</button>
  </>;
}

it('ignores stale plates and keeps manual text across a plate change', async () => {
  const old = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(response(hit)));
  render(<QueryClientProvider client={new QueryClient()}><Form /></QueryClientProvider>);
  const field = screen.getByLabelText('Agreement') as HTMLInputElement;
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  fireEvent.change(field, { target: { value: 'man' } });
  fireEvent.click(screen.getByText('Next'));
  expect(await screen.findByText(/Maximo has N for S2/)).toBeTruthy();
  await act(async () => old.resolve(response({ ...hit, agreementNo: 'OLD' })));
  expect(field.value).toBe('MAN');
  fireEvent.click(screen.getByText('Replace'));
  expect(field.value).toBe('N');
});

it('fills on mount then drops untouched suggestions for ended plates', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(hit))
    .mockResolvedValueOnce(response({ ...hit, live: false, status: 'CLOSE' })));
  render(<QueryClientProvider client={new QueryClient()}><Form /></QueryClientProvider>);
  expect(await screen.findByDisplayValue('N')).toBeTruthy();
  fireEvent.click(screen.getByText('Next'));
  expect(await screen.findByText(/has ended in Maximo/)).toBeTruthy();
  expect((screen.getByLabelText('Agreement') as HTMLInputElement).value).toBe('');
});

function setup(editable: boolean, checked: string | null, agreementLookupConfigured = true) {
  const handleSave = vi.fn();
  const client = new QueryClient();
  const job = { id:'j', vehicleNumber:'S1', agreementNo:'M', agreementCheckedAt:checked, agreementLookupConfigured } as DetailingJob;
  client.setQueryData(['detailing-job','j'], { data: { job } });
  render(<QueryClientProvider client={client}><AgreementEditor job={job} editable={editable} handleSave={handleSave} /></QueryClientProvider>);
  return { client, handleSave };
}

it('stages a different Maximo number only after explicit save', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ agreementNo:'M', maximo:hit })));
  const { handleSave } = setup(true, new Date().toISOString());
  fireEvent.click(screen.getByText('Agreement M'));
  fireEvent.click(screen.getByText('Check Maximo'));
  fireEvent.click(await screen.findByText('Use N'));
  expect(handleSave).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByDisplayValue('N'), { key:'Enter' });
  expect(handleSave).toHaveBeenCalledWith('j','agreementNo','N');
});

it('quietly refreshes a stale read-only detail and merges the result once', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ agreementNo:'M', agreementStatus:'OPEN', maximo:hit })));
  const { client } = setup(false, null);
  await waitFor(() => expect(client.getQueryData(['detailing-job','j'])).toMatchObject({ data:{job:{agreementStatus:'OPEN'}} }));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Check Maximo')).toBeNull();
});

it('retries only on request and never overwrites an entry made during the check', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({ kind: 'unavailable', reason: 'unreachable' }))
    .mockResolvedValueOnce(response(hit)));
  render(<QueryClientProvider client={new QueryClient()}><Form /></QueryClientProvider>);
  const retry = await screen.findByText('Try again');
  const field = screen.getByLabelText('Agreement') as HTMLInputElement;
  fireEvent.change(field, { target: { value: 'ty ped' } });
  fireEvent.click(retry);
  expect(await screen.findByText(/Typed by you/)).toBeTruthy();
  expect(field.value).toBe('TYPED');
  expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('fresh=1'), expect.anything());
  fireEvent.click(screen.getByText("Use Maximo's"));
  expect(field.value).toBe('N');
});

it('does not replace an optimistic edit with an older response', async () => {
  const pending = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending.promise));
  const { client } = setup(true, null);
  const key = ['detailing-job','j'];
  client.setQueryData(key, { data: { job: { id:'j', vehicleNumber:'S1', agreementNo:'NEW', agreementCheckedAt:null } } });
  await act(async () => pending.resolve(response({ agreementNo:'M', agreementStatus:'OPEN', maximo:hit })));
  expect(client.getQueryData(key)).toMatchObject({ data: { job: { agreementNo:'NEW' } } });
});

it('shows a saved agreement without an editable input when field access is denied', () => {
  function Restricted() {
    const lookup = useAgreementLookup('', 'MAN', vi.fn(), { agreementNo: 'MAN', agreementStatus: 'ACTIVE' });
    return <AgreementField id="test" lookup={lookup} readOnly />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Restricted /></QueryClientProvider>);
  expect(screen.getByText('MAN')).toBeTruthy();
  expect(screen.getByText('Active')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('skips background checks on unconfigured servers and strips spaces in the header', () => {
  vi.stubGlobal('fetch', vi.fn());
  setup(true, null, false);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Agreement M'));
  fireEvent.change(screen.getByDisplayValue('M'), { target: { value: 'ccvl 2602079' } });
  expect(screen.getByDisplayValue('CCVL2602079')).toBeTruthy();
});
