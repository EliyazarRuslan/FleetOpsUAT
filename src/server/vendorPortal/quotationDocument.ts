// Load a vendor quotation and render one of its PDFs — shared by the staff
// download route and the "send to customer" route. Staff-only.
import { renderQuotationPdf } from './pdf';
import { CustomerPricesIncomplete, fileStemOf, type QuotationPdfVariant } from './pdf.layout';
import { getStaffQuotation, type StaffQuotation } from './staffQuotation';

export class QuotationDocumentError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'QuotationDocumentError';
  }
}

export const DOCUMENT_MSG = {
  notFound: 'Quotation not found',
  notVendor: 'Documents are available for vendor quotations only',
  noLines: 'This quotation has no lines yet',
} as const;

export interface QuotationDocument {
  quotation: StaffQuotation;
  bytes: Uint8Array;
  filename: string;
}

export async function loadQuotationDocument(
  quotationId: number,
  variant: QuotationPdfVariant,
  opts: { showVendor?: boolean } = {},
): Promise<QuotationDocument> {
  const quotation = await getStaffQuotation(quotationId);
  if (!quotation) throw new QuotationDocumentError(DOCUMENT_MSG.notFound, 404);
  if (!quotation.vendorId) throw new QuotationDocumentError(DOCUMENT_MSG.notVendor, 409);
  if (quotation.pricing.items.length === 0) throw new QuotationDocumentError(DOCUMENT_MSG.noLines, 409);
  try {
    const bytes = await renderQuotationPdf(quotation, variant, opts);
    return { quotation, bytes, filename: `${fileStemOf(quotation.ref, variant)}.pdf` };
  } catch (error) {
    if (error instanceof CustomerPricesIncomplete) throw new QuotationDocumentError(error.message, 409);
    throw error;
  }
}
