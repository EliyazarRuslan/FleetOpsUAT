import type { Scene } from '../scene';
import { FAKE } from './fake';

const preview = {
  success: true,
  data: {
    tabs: [
      { name: 'Replacement Pool', rows: 38, skipped: 1, detail: '31 will update, 7 new plates' },
      { name: 'Closed Rental List', rows: 12, skipped: 0, detail: 'Replaces the Close Rental list' },
    ],
    totalRows: 50,
    newCount: 7,
    updateCount: 31,
    sample: {
      headers: ['Vehicle No.', 'Model', 'Company', 'Status'],
      rows: Array.from({ length: 6 }, (_, i) => [FAKE.plates[i + 20], FAKE.models[i], FAKE.companies[i], i % 3 === 0 ? 'Available' : 'On loan']),
    },
  },
};

export const scenes: Scene[] = [
  {
    id: 'data-load-start',
    kind: 'desktop',
    path: '/data-load?tab=replacement-pool',
    api: [],
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Fleet listing' },
      { n: 2, selector: 'li:has(span[aria-current="step"])' },
      { n: 3, selector: 'button:has-text("Download template")' },
      { n: 4, selector: 'button:has-text("Choose file")' },
      { n: 5, selector: 'button:has-text("Pull from Google Sheet")' },
    ],
  },
  {
    id: 'data-load-review',
    kind: 'desktop',
    path: '/data-load?tab=replacement-pool',
    api: [{ match: '/api/replacements/upload/preview', body: preview }],
    prepare: async (page) => {
      await page.setInputFiles('input[type="file"]', {
        name: 'Replacement Pool Vehicle Availability List.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from('fake'),
      });
      await page.getByText('Sheets detected').waitFor();
    },
    marks: [
      { n: 1, selector: 'li:has(span[aria-current="step"])' },
      { n: 2, selector: 'span:text-is("31 will update")' },
      { n: 3, selector: 'span:text-is("38 rows")' },
      { n: 4, selector: 'p.font-medium:text-is("Closed Rental List")' },
      { n: 5, selector: 'th:has-text("Vehicle No.")' },
    ],
  },
];
