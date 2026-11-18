import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import type { AccountMasterRateDocument } from '@/lib/limousineAccountRates';
import { isMissingTable } from '@/server/limousineOptions';

/** Files attached to an account master-rate period live under this storage folder. */
export const MASTER_RATE_DOCUMENT_CATEGORY = 'limousine-contracts';

export type MasterRateDocumentRow = {
  id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date | string;
};

export function toMasterRateDocumentWire(row: MasterRateDocumentRow): AccountMasterRateDocument {
  return {
    id: row.id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    url: `/api/files/${row.storage_path}`,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export function masterRateDocumentsFail(error: unknown, action: 'load' | 'upload' | 'remove') {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({
    success: false,
    error: 'Contract documents are not set up yet — run scripts/add-limousine-account-master-rates-table.ts',
  }, { status: 503 });
  console.error(`[limousine account master rate documents] ${action} failed:`, error);
  return NextResponse.json({ success: false, error: `Failed to ${action} contract documents` }, { status: 500 });
}
