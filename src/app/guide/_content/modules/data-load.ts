import type { GuideModule } from '../types';

export const dataLoad: GuideModule = {
  slug: 'data-load',
  href: '/data-load',
  title: 'Data Load',
  group: 'admin',
  purpose: 'Bring ops workbooks into FleetOps: upload a file or pull it from the Google Sheet, check it, then import.',
  whoUsesIt: 'System admins only.',
  tour: [
    {
      heading: 'Start a load',
      shot: {
        id: 'data-load-start',
        kind: 'desktop',
        alt: 'Data Load page on the Replacement pool tab with steps, sheet names and upload buttons',
        caption: 'Every loader looks the same: steps, exact sheet names, then upload.',
        marks: [
          { n: 1, label: 'Loader tabs' },
          { n: 2, label: 'Upload, Review, Result steps' },
          { n: 3, label: 'Download template' },
          { n: 4, label: 'Choose file' },
          { n: 5, label: 'Pull from Google Sheet' },
        ],
      },
      steps: [
        { text: 'Pick the loader: Fleet listing, Replacement pool or Vehicle availability.', mark: 1 },
        { text: 'Read the card. It lists the steps and the exact sheet names the file needs.' },
        { text: 'Not sure of the layout? Download the blank template first.', mark: 3, button: 'Download template' },
        { text: 'Pick your Excel file from the computer.', mark: 4, button: 'Choose file' },
        { text: 'Or pull the same workbook from the shared Google Sheet.', mark: 5, button: 'Pull from Google Sheet' },
        { text: 'The bar tracks you: Upload, then Review, then Result.', mark: 2 },
      ],
    },
    {
      heading: 'Review before you import',
      shot: {
        id: 'data-load-review',
        kind: 'desktop',
        alt: 'Data Load review step showing row counts per sheet and a sample of rows',
        caption: 'The review step shows what will change. Nothing is saved yet.',
        marks: [
          { n: 1, label: 'Review step' },
          { n: 2, label: 'Will-update count' },
          { n: 3, label: 'Rows per sheet' },
          { n: 4, label: 'A detected sheet' },
          { n: 5, label: 'Sample rows' },
        ],
      },
      steps: [
        { text: 'After the upload you land on Review. Nothing has been written yet.', mark: 1 },
        { text: 'Check the counts at the top: how many rows are new and how many will update.', mark: 2 },
        { text: 'Each detected sheet shows its row count. A skipped count means rows were ignored.', mark: 3 },
        { text: 'Check each sheet you expected is listed, such as Closed Rental List.', mark: 4 },
        { text: 'Look at the sample rows. Do the plates and companies look right?', mark: 5 },
        { text: 'Read the yellow note. It says exactly what the import replaces.' },
        { text: 'Happy? Press the Import button. Not happy? Press Back and fix the file.', button: 'Back' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I update the fleet listing?',
      steps: ['Open the Fleet listing tab.', 'Choose your file or press Pull from Google Sheet.', 'Check the column mapping. Vehicle No must be mapped.', 'Press Import, then read the created, updated and skipped counts.'],
      tip: 'Vehicles are matched by vehicle number. New ones are added, existing ones updated.',
    },
    {
      question: 'How do I refresh the replacement pool and the Close Rental list?',
      steps: ['Open Replacement pool.', 'Upload the workbook or pull it from Google Sheet.', 'Check both sheets on Review.', 'Press Import.'],
      tip: 'The "Closed Rental List" sheet replaces the whole Close Rental list. Without it, that list stays as it is.',
    },
    {
      question: 'How do I reload vehicle availability?',
      steps: ['Open Vehicle availability.', 'Upload the "Availability As Of" workbook.', 'Check the row counts for each sheet.', 'Press Import.'],
      tip: 'Each sheet replaces its whole tab. Edits made in the app since the last load are overwritten.',
    },
    {
      question: 'How do I refresh the GBCR customers?',
      steps: ['Open Settings, then Data Sync.', 'Find the GBCR Customers card.', 'Press Run Import and read the result line.'],
    },
    {
      question: 'What if the upload is rejected?',
      steps: ['Read the message that appears.', 'Compare your sheet names with the card. Spaces count.', 'Use the Copy button beside a name to paste it exactly.'],
    },
  ],
  terms: [
    { term: 'Loader', meaning: 'One tab that loads one register, such as Fleet listing.' },
    { term: 'Column mapping', meaning: 'Matching each column in your file to a FleetOps field.' },
    { term: 'Fleet listing import', meaning: 'Adds new vehicles and updates existing ones, matched by vehicle number.' },
    { term: 'Full replace', meaning: 'Delete what is there, then load the sheet. Used by Vehicle availability.' },
    { term: 'Pull from Google Sheet', meaning: 'Fetches the shared sheet as if you had uploaded it.' },
  ],
  watchOut: [
    'Only system admins can open this page.',
    'Vehicle availability replaces each tab completely. Check the review before you import.',
    'Sheet names must match exactly, spaces included. Use the Copy button.',
    'The page does not record who loaded what or when yet. Keep your own note.',
  ],
};
