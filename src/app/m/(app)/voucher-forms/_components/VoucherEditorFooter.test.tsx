/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import VoucherEditorFooter from './VoucherEditorFooter';

afterEach(cleanup);

function renderFooter(extra: { canGenerate?: boolean; missing?: string[]; holdReason?: string | null } = {}) {
  render(
    <VoucherEditorFooter
      readOnly={false}
      hasPdf={false}
      canGenerate={extra.canGenerate ?? true}
      missing={extra.missing ?? []}
      holdReason={extra.holdReason}
      generating={false}
      saving={false}
      generateError=""
      onViewPdf={vi.fn()}
      onGenerate={vi.fn()}
    />,
  );
}

describe('VoucherEditorFooter — Issue hold (pre-open)', () => {
  it('disables Generate with the hold reason even when every signature is in', () => {
    renderFooter({ holdReason: 'Front left tyre: enter DOT week/year (WWYY)' });
    expect(screen.getByRole('button', { name: 'Generate voucher' })).toBeDisabled();
    expect(screen.getByText('Front left tyre: enter DOT week/year (WWYY)')).toBeInTheDocument();
  });

  it('the hold reason outranks a missing signature', () => {
    renderFooter({ canGenerate: false, missing: ['Checked by'], holdReason: 'Say which warning lights are on' });
    expect(screen.getByText('Say which warning lights are on')).toBeInTheDocument();
    expect(screen.queryByText(/Still needed/)).not.toBeInTheDocument();
  });

  it('without a hold the footer is unchanged', () => {
    renderFooter({ canGenerate: false, missing: ['Checked by'] });
    expect(screen.getByText('Still needed: Checked by.')).toBeInTheDocument();
    cleanup();
    renderFooter();
    expect(screen.getByRole('button', { name: 'Generate voucher' })).toBeEnabled();
  });
});
