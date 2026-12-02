import type { GuideModule } from '../types';

export const CUSTOMERS: GuideModule = {
  slug: 'customers',
  href: '/customers',
  title: 'Customers',
  group: 'records',
  purpose: 'A read-only directory of agreement customers, their vehicles and their contract terms.',
  whoUsesIt: 'Everyone in after-sales who needs to check a customer’s contract or plates.',
  tour: [
    {
      heading: 'Find a customer',
      shot: {
        id: 'customers-list',
        kind: 'desktop',
        alt: 'The Customers list showing name, registration numbers, code, agreements, salesperson and contract end.',
        caption: 'One row per customer. An Expired badge means the latest contract has ended.',
        marks: [
          { n: 1, label: 'Search box' },
          { n: 2, label: 'Reg no column' },
          { n: 3, label: 'Agreements count' },
          { n: 4, label: 'Expired badge' },
          { n: 5, label: 'Export' },
        ],
      },
      steps: [
        { text: 'Search by customer name, customer code or plate.', mark: 1 },
        { text: 'The count at the right shows how many customers match.' },
        { text: 'Reg no shows the first plate. A +2 means two more plates.', mark: 2 },
        { text: 'Agreements counts the rental agreements the customer holds.', mark: 3 },
        { text: 'Expired appears under Contract end when the latest end date has passed.', mark: 4 },
        { text: 'Download the directory as a spreadsheet.', mark: 5, button: 'Export (.xlsx)' },
      ],
    },
    {
      heading: 'Open the contract details',
      shot: {
        id: 'customers-expanded',
        kind: 'desktop',
        alt: 'An expanded customer row with customer information on the left and an expanded agreement on the right.',
        caption: 'Click a customer, then click an agreement to see every vehicle and term.',
        marks: [
          { n: 1, label: 'Customer information' },
          { n: 2, label: 'Agreements table' },
          { n: 3, label: 'Agreement details' },
          { n: 4, label: 'Own damage excess' },
        ],
      },
      steps: [
        { text: 'Click a customer row. It opens in place.' },
        { text: 'Customer information has the code, address, phone, email and salesperson.', mark: 1 },
        { text: 'The Agreements table lists each agreement with its plates, dates, bill cycle and rental.', mark: 2 },
        { text: 'Click an agreement to see its vehicles and full terms.', mark: 3 },
        { text: 'Check the excess figures before you quote a customer for damage.', mark: 4 },
      ],
    },
  ],
  recipes: [
    {
      question: 'Whose contract is this plate on?',
      steps: ['Type the plate in Search.', 'Click the customer row.', 'Open the agreement to see the dates and terms.'],
    },
    {
      question: 'What is the customer’s excess for own damage?',
      steps: [
        'Open the customer, then the agreement.',
        'Look for Own damage excess in the terms grid.',
      ],
    },
    {
      question: 'How do I open a customer from the top search bar?',
      steps: [
        'Type the customer code or name in the top bar.',
        'Pick the customer. The page opens with that customer already expanded.',
      ],
    },
    {
      question: 'When does a customer’s contract end?',
      steps: ['Read Contract end on the customer row.', 'Open the customer to see each agreement’s own end date.'],
    },
  ],
  terms: [
    { term: 'Agreement', meaning: 'A rental contract. One customer can hold several.' },
    { term: 'Reg no', meaning: 'The registration number (plate) of a vehicle on the contract.' },
    { term: 'Bill cycle', meaning: 'How often the customer is billed, for example Monthly.' },
    { term: 'Excess', meaning: 'The amount the customer pays towards a claim before insurance covers the rest.' },
    { term: 'Period of hire', meaning: 'The length of the contract in months.' },
  ],
  watchOut: [
    'This page is read only. Customer and contract data come from the agreements system.',
    'Contract end on the customer row is the latest end date across all agreements.',
    'Results load 50 customers at a time. Use the page numbers at the bottom.',
  ],
};
