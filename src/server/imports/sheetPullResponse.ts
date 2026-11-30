// The shared answer of the Data Load "Pull from Google Sheet" routes: the
// loader's sheet as an .xlsx workbook for the browser to preview, or why it
// could not be pulled. Nothing is written; an import only follows the preview.
import { NextResponse } from 'next/server';
import { pullConfiguredSheet, SheetPullError, type SheetPullCode, type SheetSource } from './googleSheet';

const STATUS: Record<SheetPullCode, number> = {
  NOT_CONFIGURED: 503,
  KEY_UNREADABLE: 503,
  KEY_REJECTED: 502,
  NO_ACCESS: 502,
  NOT_A_WORKBOOK: 502,
  TOO_LARGE: 413,
  UNREACHABLE: 502,
};

/** The pulled workbook (never cached), or the reason as JSON with a status. Logged under `[<source>-sheet-pull]`. */
export async function sheetPullResponse(source: SheetSource, userId: number | string): Promise<NextResponse> {
  const tag = `[${source}-sheet-pull]`;
  try {
    const bytes = await pullConfiguredSheet(source);
    console.info(`${tag} ${Math.round(bytes.byteLength / 1024)} KB pulled for preview by user ${userId}`);
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof SheetPullError) {
      console.error(`${tag} ${error.code}: ${error.message}`);
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: STATUS[error.code] });
    }
    console.error(`${tag} failed:`, error);
    return NextResponse.json({ success: false, error: 'Failed to pull the Google Sheet' }, { status: 500 });
  }
}
