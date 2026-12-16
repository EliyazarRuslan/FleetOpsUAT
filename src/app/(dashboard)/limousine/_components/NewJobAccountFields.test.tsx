// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NewJobAccountFields from './NewJobAccountFields';
import { SubconPicker } from './SubconRatesTab';

const refetchSearch = vi.fn();
const accounts = [
  {
    id: 'account-1',
    account_code: 'TEST-ACCOUNT-001',
    company_name: 'Example Mobility Pte Ltd',
    prefix: 'Ms.',
    first_name: 'Alex',
    last_name: 'Example',
    account_email: 'alex.example@example.invalid',
    persons_in_charge: [
      { prefix: 'Ms.', first_name: 'Alex', last_name: 'Example', email: 'alex.example@example.invalid', phone: '+65 6000 0001' },
      { prefix: 'Mr.', first_name: 'Jamie', last_name: 'Sample', email: 'jamie.sample@example.invalid', phone: '+65 6000 0002' },
    ],
  },
];

const bookedByContacts = [
  { id: 'booked-1', contactType: 'BOOKED_BY', fullName: 'Phoebe Tan', phone: '+65 6000 0003', email: 'phoebe@example.invalid' },
  { id: 'booked-2', contactType: 'BOOKED_BY', fullName: 'Jamie Lee', phone: '+65 6000 0004', email: 'jamie@example.invalid' },
];

const { invalidateContactQueries } = vi.hoisted(() => ({
  invalidateContactQueries: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    if (queryKey.includes('unmatched')) {
      return { data: { data: [] }, isSuccess: true, isFetching: false, isError: false };
    }
    if (queryKey.includes('stale')) {
      return {
        isError: true, error: new Error('Offline'), refetch: refetchSearch,
        data: { data: queryKey[0] === 'limousine-job-contacts' ? bookedByContacts : accounts },
      };
    }
    if (queryKey.includes('offline')) {
      return { isError: true, error: new Error('Offline'), refetch: refetchSearch };
    }
    if (queryKey[0] === 'limousine-job-contacts') {
      const query = String(queryKey[3] ?? '').toLowerCase();
      const contacts = query.length === 1
        ? []
        : query
        ? bookedByContacts.filter((contact) => [contact.fullName, contact.phone, contact.email]
          .some((value) => value?.toLowerCase().startsWith(query)))
        : bookedByContacts;
      return {
        data: {
          success: true,
          data: queryKey[2] === 'BOOKED_BY' ? contacts : [],
          exactMatch: bookedByContacts.some((contact) => contact.fullName.toLowerCase() === query),
        },
        isSuccess: true, isFetching: false, isError: false, error: null,
      };
    }
    if (queryKey[0] === 'limousine-subcons') {
      return {
        data: { success: true, data: [{ id: 'sub-1', name: 'Top Limo' }, { id: 'sub-2', name: 'Luxury Limo' }] },
        isSuccess: true, isFetching: false, isError: false, error: null,
      };
    }
    return {
      data: queryKey[0] === 'limousine-options' ? { success: true, data: [] } : { success: true, data: accounts },
      isSuccess: true, isFetching: false, isError: false,
    };
  },
  useMutation: () => ({ mutate: vi.fn(), isPending: false, isError: false, reset: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: invalidateContactQueries }),
}));

vi.mock('@/hooks/useDebounced', () => ({
  useDebounced: (value: string) => value,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  invalidateContactQueries.mockClear();
  refetchSearch.mockClear();
});

describe('NewJobAccountFields', () => {
  it('limits compact field text to desktop so phones can use the dashboard font size', () => {
    render(<NewJobAccountFields />);
    const fields = ['Company Name', 'PO/Client Ref', 'Starting Mileage', 'End Mileage']
      .map(label => screen.getByLabelText(label));
    fireEvent.click(screen.getByRole('radio', { name: 'Farm-Out' }));
    fields.push(screen.getByLabelText('Sub-Con'));
    for (const field of fields) {
      expect(field.classList).toContain('dashboard-control');
      expect(field.classList).toContain('md:!text-xs');
      expect(field.classList).not.toContain('!text-xs');
    }
  });

  it('links account, billing contact, and company when an account match is selected', () => {
    render(<NewJobAccountFields />);

    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    expect(screen.getByRole('columnheader', { name: 'Company Account Code' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Company Name' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Contact Name' })).toBeTruthy();
    expect(screen.getByRole('table').classList.contains('table-fixed')).toBe(true);
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    expect((screen.getByRole('combobox', { name: 'Account number' }) as HTMLInputElement).value).toBe('TEST-ACCOUNT-001');
    expect((screen.getByRole('combobox', { name: 'Billing Contact' }) as HTMLInputElement).value).toBe('Ms. Alex Example');
    expect((company as HTMLInputElement).value).toBe('Example Mobility Pte Ltd');

    const billing = screen.getByRole('combobox', { name: 'Billing Contact' });
    fireEvent.change(billing, { target: { value: 'Jamie Sample' } });
    const contactOption = screen.getByRole('option', { name: /Jamie Sample/ });
    fireEvent.mouseDown(contactOption);

    expect((screen.getByRole('combobox', { name: 'Account number' }) as HTMLInputElement).value).toBe('TEST-ACCOUNT-001');
    expect((billing as HTMLInputElement).value).toBe('Mr. Jamie Sample');
    expect((company as HTMLInputElement).value).toBe('Example Mobility Pte Ltd');
  });

  it('shows only the three account-selection fields', () => {
    const { container } = render(<NewJobAccountFields />);

    const fields = ['account', 'billing', 'company'].map((field) => screen.getByRole('combobox', { name: field === 'account' ? 'Account number' : field === 'billing' ? 'Billing Contact' : 'Company Name' }));
    expect(fields.map((field) => field.id)).toEqual([
      'lj-new-job-account',
      'lj-new-job-billing',
      'lj-new-job-company',
    ]);
    expect(container.querySelector('.grid-cols-\\[1fr_1fr_1\\.2fr\\]')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(fields.every((field) => !field.hasAttribute('placeholder'))).toBe(true);
    expect(screen.queryByRole('button', { name: /Create job/i })).toBeNull();
  });

  it('groups the booking and passenger fields under section headings', () => {
    const { container } = render(<NewJobAccountFields />);

    expect(screen.getByRole('heading', { name: 'Booked By Detail' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Passenger:' })).toBeTruthy();
    expect(screen.getAllByLabelText('Name')).toHaveLength(2);
    expect(screen.getAllByLabelText('Phone No.')).toHaveLength(2);
    expect(screen.getAllByLabelText('Email')).toHaveLength(2);
    expect(screen.getByLabelText('PO/Client Ref')).toBeTruthy();
    expect(container.querySelector('.border-t')).toBeTruthy();
    const bookedBy = screen.getByRole('heading', { name: 'Booked By Detail' });
    const passenger = screen.getByRole('heading', { name: 'Passenger:' });
    expect(bookedBy.compareDocumentPosition(passenger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bookedBy.parentElement?.querySelector('.grid-cols-3')).toBeTruthy();
    expect(passenger.parentElement?.querySelector('.grid-cols-3')).toBeTruthy();
  });

  it('keeps contact fields manual until an account is selected', () => {
    render(<NewJobAccountFields />);

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    fireEvent.change(bookedByName, { target: { value: 'Phoebe Tan' } });

    expect((bookedByName as HTMLInputElement).value).toBe('Phoebe Tan');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('table', { name: /saved contacts/i })).toBeNull();
  });

  it('searches contacts after two characters and fills the matching fields', () => {
    render(<NewJobAccountFields />);
    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    fireEvent.change(bookedByName, { target: { value: 'Ph' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Phoebe Tan/ }));

    expect((bookedByName as HTMLInputElement).value).toBe('Phoebe Tan');
    expect((screen.getByLabelText('Phone No.', { selector: '#lj-new-job-bookedByPhone' }) as HTMLInputElement).value).toBe('+65 6000 0003');
    expect((screen.getByLabelText('Email', { selector: '#lj-new-job-bookedByEmail' }) as HTMLInputElement).value).toBe('phoebe@example.invalid');

    const passengerName = screen.getByLabelText('Name', { selector: '#lj-new-job-passengerName' });
    fireEvent.change(passengerName, { target: { value: 'Ph' } });
    fireEvent.change(passengerName, { target: { value: 'Madonna' } });
    expect(screen.queryByRole('button', { name: /Save this Passenger contact to Example Mobility/ })).toBeNull();
    expect(screen.queryByText(/No saved contact matches/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Phone No.', { selector: '#lj-new-job-passengerPhone' }), { target: { value: '+65 6000 0005' } });
    fireEvent.change(screen.getByLabelText('Email', { selector: '#lj-new-job-passengerEmail' }), { target: { value: 'madonna@example.invalid' } });
    expect(screen.getByRole('button', { name: /Save this Passenger contact to Example Mobility/ })).toBeTruthy();
  });

  it('uses the account search dropdown style and prefix filtering for saved contacts', () => {
    render(<NewJobAccountFields />);
    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    fireEvent.focus(bookedByName);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Contact Name' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Phone No.' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Email' })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Phoebe Tan/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Jamie Lee/ })).toBeTruthy();

    fireEvent.change(bookedByName, { target: { value: 'p' } });
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.change(bookedByName, { target: { value: 'ph' } });
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('option', { name: /Phoebe Tan/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Jamie Lee/ })).toBeNull();
  });

  it('suggests updating the complete saved contact when phone or email changes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: 'booked-1', contactType: 'BOOKED_BY', fullName: 'Phoebe Tan', phone: '+65 6999 0003', email: 'phoebe.updated@example.invalid' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<NewJobAccountFields />);
    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    fireEvent.change(bookedByName, { target: { value: 'Ph' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Phoebe Tan/ }));

    const phone = screen.getByLabelText('Phone No.', { selector: '#lj-new-job-bookedByPhone' });
    fireEvent.focus(phone);
    fireEvent.change(phone, { target: { value: '+65 6999 0003' } });
    expect(screen.getByText('Update this saved Booked By contact?')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Contact Name' })).toBeTruthy();
    expect(screen.getByText('+65 6999 0003')).toBeTruthy();
    const email = screen.getByLabelText('Email', { selector: '#lj-new-job-bookedByEmail' });
    fireEvent.change(email, { target: { value: 'phoebe.updated@example.invalid' } });
    expect(screen.getByText('phoebe.updated@example.invalid')).toBeTruthy();
    fireEvent.change(bookedByName, { target: { value: '' } });
    fireEvent.change(phone, { target: { value: '' } });
    fireEvent.change(email, { target: { value: '' } });
    expect(screen.queryByText('Update this saved Booked By contact?')).toBeNull();
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('option', { name: /Phoebe Tan/ })).toBeTruthy();
    fireEvent.change(bookedByName, { target: { value: 'Phoebe Tan' } });
    fireEvent.change(phone, { target: { value: '+65 6999 0003' } });
    fireEvent.change(email, { target: { value: 'phoebe.updated@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update saved contact' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/contacts/booked-1');
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body as string)).toEqual({
      fullName: 'Phoebe Tan',
      phone: '+65 6999 0003',
      email: 'phoebe.updated@example.invalid',
    });
  });

  it('offers saving a changed unique name as new when declining to update', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: 'booked-3', contactType: 'BOOKED_BY', fullName: 'Phoebe', phone: '+65 6000 0003', email: 'phoebe.new@example.invalid' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<NewJobAccountFields />);
    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    fireEvent.change(bookedByName, { target: { value: 'Ph' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Phoebe Tan/ }));
    fireEvent.change(bookedByName, { target: { value: 'Phoebe' } });
    fireEvent.change(screen.getByLabelText('Phone No.', { selector: '#lj-new-job-bookedByPhone' }), { target: { value: '+65 6000 0003' } });
    fireEvent.change(screen.getByLabelText('Email', { selector: '#lj-new-job-bookedByEmail' }), { target: { value: 'phoebe.new@example.invalid' } });

    fireEvent.click(screen.getByRole('button', { name: 'No, save as new' }));
    fireEvent.change(bookedByName, { target: { value: 'Another name' } });
    expect(screen.getByRole('button', { name: /Save this Booked By contact/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save as new Booked By contact' })).toBeNull();
    fireEvent.change(bookedByName, { target: { value: 'Phoebe' } });
    const saveButton = await screen.findByRole('button', { name: 'Save as new Booked By contact' });
    expect(screen.getByRole('option', { name: /Phoebe Tan/ })).toBeTruthy();
    fireEvent.click(saveButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({
      contactType: 'BOOKED_BY',
      fullName: 'Phoebe',
      phone: '+65 6000 0003',
      email: 'phoebe.new@example.invalid',
    });
  });

  it('saves a new name and its phone and email to the selected account contacts', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: 'booked-2', contactType: 'BOOKED_BY', fullName: 'Jordan Lee', phone: '+65 6000 0004', email: 'jordan@example.invalid' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<NewJobAccountFields />);
    const company = screen.getByRole('combobox', { name: 'Company Name' });
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /TEST-ACCOUNT-001 Example Mobility Pte Ltd Ms\. Alex Example/ }));

    const bookedByName = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
    const bookedByPhone = screen.getByLabelText('Phone No.', { selector: '#lj-new-job-bookedByPhone' });
    fireEvent.change(bookedByName, { target: { value: 'Jordan Lee' } });
    fireEvent.blur(bookedByName, { relatedTarget: bookedByPhone });
    fireEvent.change(bookedByPhone, { target: { value: '+65 6000 0004' } });
    fireEvent.change(screen.getByLabelText('Email', { selector: '#lj-new-job-bookedByEmail' }), { target: { value: 'jordan@example.invalid' } });
    await waitFor(() => expect(screen.getByRole('button', { name: /Save this Booked By contact to Example Mobility/ })).toBeTruthy());
    expect(screen.getByText('Jordan Lee')).toBeTruthy();
    expect(screen.getByText('+65 6000 0004')).toBeTruthy();
    expect(screen.getByText('jordan@example.invalid')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Save this Booked By contact to Example Mobility/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(invalidateContactQueries).toHaveBeenCalledWith({
      queryKey: ['limousine-job-contacts', 'account-1', 'BOOKED_BY'],
    });
    expect(screen.getByRole('status').textContent).toBe('Contact saved.');
    expect(screen.queryByText(/No saved contact matches/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Save this Booked By contact/ })).toBeNull();
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(options.body as string)).toEqual({
      contactType: 'BOOKED_BY',
      fullName: 'Jordan Lee',
      phone: '+65 6000 0004',
      email: 'jordan@example.invalid',
    });
    expect((screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' }) as HTMLInputElement).value).toBe('Jordan Lee');
  });

  it('groups assignment type and Driver/Vehicle fields outside the account information panel', () => {
    render(<NewJobAccountFields />);

    expect(screen.getByRole('radiogroup', { name: 'Assignment Type' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'In-House' }).getAttribute('aria-checked')).toBe('true');
    const accountSection = screen.getByRole('region', { name: 'Account' });
    const assignmentSection = screen.getByRole('region', { name: 'Assignment and Vehicle' });
    expect(assignmentSection).toBeTruthy();
    expect(accountSection.contains(assignmentSection)).toBe(false);
    expect(assignmentSection.contains(screen.getByRole('heading', { name: 'In-House Details' }))).toBe(true);
    expect(screen.getByLabelText('Driver')).toBeTruthy();
    expect(screen.getByLabelText('Car')).toBeTruthy();
    expect(screen.getByLabelText('Vehicle Type')).toBeTruthy();
    expect((screen.getByLabelText('Driver') as HTMLInputElement).required).toBe(false);
    expect((screen.getByLabelText('Car') as HTMLInputElement).required).toBe(false);
    expect((screen.getByLabelText('Vehicle Type') as HTMLInputElement).required).toBe(false);
    expect(accountSection.compareDocumentPosition(assignmentSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('places pre-job charges in a separate set below the assignment panel', () => {
    render(<NewJobAccountFields preJobCharges={<fieldset><legend>Pre-job charges</legend></fieldset>} />);

    const assignmentSection = screen.getByRole('region', { name: 'Assignment and Vehicle' });
    const charges = screen.getByRole('group', { name: 'Pre-job charges' });
    expect(assignmentSection.contains(charges)).toBe(false);
    expect(assignmentSection.compareDocumentPosition(charges) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(charges.parentElement).toBe(assignmentSection.parentElement);
  });

  it('switches to optional Sub-Con and Vehicle Type fields for Farm-Out', () => {
    render(<NewJobAccountFields />);

    fireEvent.click(screen.getByRole('radio', { name: 'Farm-Out' }));

    expect(screen.getByRole('radio', { name: 'Farm-Out' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByLabelText('Sub-Con')).toBeTruthy();
    expect(screen.getByLabelText('Vehicle Type')).toBeTruthy();
    expect(screen.queryByLabelText('Driver')).toBeNull();
    expect(screen.queryByLabelText('Car')).toBeNull();
    const assignmentSection = screen.getByRole('region', { name: 'Assignment and Vehicle' });
    expect(assignmentSection.contains(screen.getByRole('heading', { name: 'Farm-Out Details' }))).toBe(true);
    expect((screen.getByLabelText('Sub-Con') as HTMLInputElement).required).toBe(false);
    expect((screen.getByLabelText('Vehicle Type') as HTMLInputElement).required).toBe(false);
  });

  it('keeps the selected subcon name visible when the picker is reopened', () => {
    render(<SubconPicker selected={{ id: 'sub-1', name: 'Top Limo' }} onSelect={vi.fn()} />);

    const input = screen.getByRole('combobox', { name: 'Subcon' });
    expect((input as HTMLInputElement).value).toBe('Top Limo');
    fireEvent.focus(input);
    expect((input as HTMLInputElement).value).toBe('Top Limo');
    fireEvent.change(input, { target: { value: 'Top' } });
    expect((input as HTMLInputElement).value).toBe('Top');
  });

  it('raises an open account table above adjacent fields', () => {
    const { container } = render(<NewJobAccountFields />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Account number' }), { target: { value: 'Example Mobility' } });

    expect(container.querySelector('.z-30')).toBeTruthy();
  });

  it('keeps the information section fixed-width and left-aligned', () => {
    const { container } = render(<NewJobAccountFields />);

    const section = screen.getByRole('region', { name: 'Account' });
    expect(section).toBeTruthy();
    expect(section.parentElement?.classList.contains('w-[724px]')).toBe(true);
    expect(section.querySelector('.grid-cols-\\[1fr_1fr_1\\.2fr\\]')).toBeTruthy();
    expect(container.querySelector('section[aria-labelledby="lj-account-details-heading"]')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Route Information' })).toBeNull();
  });
  it('shows Starting / End Mileage under In-House Details only, accepting whole numbers', async () => {
    const onChange = vi.fn();
    render(<NewJobAccountFields onChange={onChange} />);
    const start = screen.getByLabelText('Starting Mileage') as HTMLInputElement;
    fireEvent.change(start, { target: { value: '12a3.45' } });
    expect(start.value).toBe('12345');
    fireEvent.change(screen.getByLabelText('End Mileage'), { target: { value: '12410' } });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ startMileage: '12345', endMileage: '12410' })));

    fireEvent.click(screen.getByRole('radio', { name: 'Farm-Out' }));
    expect(screen.queryByLabelText('Starting Mileage')).toBeNull();
    expect(screen.queryByLabelText('End Mileage')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'In-House' }));
    expect((screen.getByLabelText('Starting Mileage') as HTMLInputElement).value).toBe('12345');
  });
});

it.each(['accounts', 'saved contacts'])('offers Retry instead of failed %s suggestions', async (what) => {
  render(<NewJobAccountFields />);
  const company = screen.getByLabelText('Company Name');
  if (what === 'saved contacts') {
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Alex Example/ }));
  }
  const input = what === 'accounts' ? company : screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
  fireEvent.change(input, { target: { value: 'offline' } });
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/No matching/)).toBeNull();
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refetchSearch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});

it.each(['accounts', 'saved contacts'])('keeps stale %s and Retry together in the positioned popup', (what) => {
  render(<NewJobAccountFields />);
  const company = screen.getByLabelText('Company Name');
  if (what === 'saved contacts') {
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Alex Example/ }));
  }
  const input = what === 'accounts' ? company : screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
  fireEvent.change(input, { target: { value: 'stale' } });
  const popup = screen.getByRole('table').closest('.fixed');
  expect(popup?.contains(screen.getByRole('alert'))).toBe(true);
  expect(popup?.hasAttribute('style')).toBe(false);
  const retry = screen.getByRole('button', { name: 'Retry' });
  expect(fireEvent.mouseDown(retry)).toBe(false);
  fireEvent.click(retry);
  expect(refetchSearch).toHaveBeenCalledOnce();
});

it('uses short headings for empty account and saved contact searches', () => {
  render(<NewJobAccountFields />);
  const company = screen.getByLabelText('Company Name');
  fireEvent.change(company, { target: { value: 'unmatched' } });
  expect(screen.getByText('No matching accounts')).toBeTruthy();
  expect(screen.getByText(/Try another search\./)).toBeTruthy();
  fireEvent.change(company, { target: { value: 'Example Mobility' } });
  fireEvent.mouseDown(screen.getByRole('option', { name: /Alex Example/ }));
  const name = screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
  fireEvent.change(name, { target: { value: 'unmatched' } });
  expect(screen.getByText('No matching saved contacts')).toBeTruthy();
  expect(screen.getByText(/Try another name\./)).toBeTruthy();
});

it.each(['accounts', 'saved contacts'])('tabs to portaled Retry and back for %s', async (what) => {
  render(<NewJobAccountFields />);
  const company = screen.getByLabelText('Company Name');
  if (what === 'saved contacts') {
    fireEvent.change(company, { target: { value: 'Example Mobility' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Alex Example/ }));
  }
  const input = what === 'accounts' ? company : screen.getByLabelText('Name', { selector: '#lj-new-job-bookedByName' });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: 'offline' } });
  const retry = screen.getByRole('button', { name: 'Retry' });
  vi.useFakeTimers();
  try {
    fireEvent.keyDown(input, { key: 'Tab' });
    act(() => vi.advanceTimersByTime(200));
    expect(document.activeElement).toBe(retry);
    fireEvent.keyDown(retry, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(document.activeElement).toBe(retry);
    await act(async () => { fireEvent.click(retry); });
    expect(refetchSearch).toHaveBeenCalledOnce();
    // A retry can replace the button with a loading indicator.
    expect(document.activeElement).toBe(input);
    act(() => screen.getByLabelText('PO/Client Ref').focus());
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
