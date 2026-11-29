/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import WorkshopInfoCard from './WorkshopInfoCard';
import { telHref, type WorkshopInfo } from '@/lib/mobile/workshopInfo';

const INFO: WorkshopInfo = {
  cceCustomer: 'Effendy-YJ',
  company: 'PFEIFFER VACUUM SINGAPORE PTE. LTD.',
  workshop: 'PML BMW Service Centre - Free SVC',
  accidentTo: 'Esteem',
  towingVendor: 'PML',
  towPhone: '6377 0085',
  keyPressRemote: null,
  keyPressManual: null,
  dpsFmp: null,
  nextServicingMileage: '45000',
  obuInstallBy: null,
  vepInstall: 'Yes',
  noReplClause: null,
};

afterEach(cleanup);

describe('WorkshopInfoCard', () => {
  it('lists every Jotform workshop field, blanks as "Not provided"', () => {
    render(<WorkshopInfoCard info={INFO} plateFound online />);
    expect(screen.getByRole('heading', { name: 'Workshop information' })).toBeTruthy();
    for (const label of [
      'CCE Customer',
      'Company',
      'Workshop',
      'Accident To',
      'Towing Vendor',
      'Tow Phone',
      'Key Press Remote Only',
      'Key Press Manual Key Only',
      'DPS FMP',
      'Next Servicing Mileage',
      'OBU Install Agent',
      'VEP',
      'No Repl/C&D/Termination Clause',
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText('PML BMW Service Centre - Free SVC')).toBeTruthy();
    expect(screen.getAllByText('Not provided')).toHaveLength(5);
  });

  it('makes the tow phone tap-to-call', () => {
    render(<WorkshopInfoCard info={INFO} plateFound online />);
    expect(screen.getByRole('link', { name: '6377 0085' }).getAttribute('href')).toBe('tel:63770085');
  });

  it('notes the info needs a connection when a found plate has none offline', () => {
    render(<WorkshopInfoCard info={null} plateFound online={false} />);
    expect(screen.getByText(/back online/)).toBeTruthy();
  });

  it('renders nothing before a plate is found', () => {
    const { container } = render(<WorkshopInfoCard info={undefined} plateFound={false} online />);
    expect(container.innerHTML).toBe('');
  });
});

describe('telHref', () => {
  it('keeps digits and a leading plus, needs a real number', () => {
    expect(telHref('6377 0085')).toBe('tel:63770085');
    expect(telHref('+65 6377-0085')).toBe('tel:+6563770085');
    expect(telHref('n/a')).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});
