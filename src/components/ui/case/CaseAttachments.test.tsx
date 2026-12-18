// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CaseAttachments from './CaseAttachments';

afterEach(cleanup);
const urls = ['/api/uploads/a', '/api/uploads/b'];
const captions = { '/api/uploads/a': { mimeType: 'application/pdf', at: null }, '/api/uploads/b': { mimeType: 'application/pdf', at: null } };

describe('CaseAttachments tile hooks', () => {
  it('hides Remove only where hideRemove says so', () => {
    render(<CaseAttachments urls={urls} captions={captions} label="Job" onRemove={vi.fn()} hideRemove={u => u.endsWith('/a')} />);
    expect(screen.queryByRole('button', { name: 'Remove attachment 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove attachment 2' })).toBeInTheDocument();
  });

  it('renders the extra content under its tile', () => {
    render(<CaseAttachments urls={urls} captions={captions} label="Job" renderTileExtra={u => (u.endsWith('/b') ? <span>Awaiting signature</span> : null)} />);
    expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('Awaiting signature');
    expect(screen.getAllByRole('listitem')[0]).not.toHaveTextContent('Awaiting signature');
  });
});
