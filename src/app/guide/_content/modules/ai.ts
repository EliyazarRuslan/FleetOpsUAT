import type { GuideModule } from '../types';

export const ai: GuideModule = {
  slug: 'ai',
  href: '/ai',
  title: 'AI Insights',
  group: 'insights',
  purpose: 'Flags unusual patterns, projects demand and ranks vehicles by service urgency.',
  whoUsesIt: 'Managers and branch managers.',
  tour: [
    {
      heading: 'Check the anomalies',
      shot: {
        id: 'ai-anomalies',
        kind: 'desktop',
        alt: 'AI Insights Anomalies tab with severity tiles and a list of flagged vehicles',
        caption: 'Anomalies: unusual patterns flagged for someone to review.',
        marks: [
          { n: 1, label: 'Anomalies tab' },
          { n: 2, label: 'Critical count' },
          { n: 3, label: 'Type filter' },
          { n: 4, label: 'One flagged item' },
        ],
      },
      steps: [
        { text: 'Open the Anomalies tab. It lists things that look out of the ordinary.', mark: 1, button: 'Anomalies' },
        { text: 'The tiles count them by severity. Start with Critical.', mark: 2 },
        { text: 'Narrow the list to one kind of problem with the type filter.', mark: 3, button: 'All types' },
        { text: 'Each card names what was flagged and says why.', mark: 4 },
        { text: 'Treat a flag as a prompt to look. Check the facts before you act.' },
      ],
    },
    {
      heading: 'Plan service work',
      shot: {
        id: 'ai-maintenance',
        kind: 'desktop',
        alt: 'AI Insights Maintenance tab with vehicles ranked by an urgency score from 0 to 100',
        caption: 'Maintenance: vehicles ranked by how urgently they may need service.',
        marks: [
          { n: 1, label: 'Maintenance tab' },
          { n: 2, label: 'Urgent count' },
          { n: 3, label: 'Score column' },
          { n: 4, label: 'Recommendation column' },
        ],
      },
      steps: [
        { text: 'Open the Maintenance tab for a ranked list of vehicles.', mark: 1, button: 'Maintenance' },
        { text: 'Urgent means a score of 70 or more. Watch is 30 to 69.', mark: 2 },
        { text: 'The score runs from 0 to 100. Higher means look sooner.', mark: 3 },
        { text: 'Read the recommendation, then click the plate to open the vehicle.', mark: 4 },
        { text: 'The score uses service history, repairs, age and cost. It covers the 50 highest-cost vehicles only.' },
      ],
    },
    {
      heading: 'Look ahead',
      shot: {
        id: 'ai-forecast',
        kind: 'desktop',
        alt: 'AI Insights Demand forecast tab with a line chart of work orders and a dashed forecast',
        caption: 'Demand forecast: solid line is what happened, dashed line is the projection.',
        marks: [
          { n: 1, label: 'Demand forecast tab' },
          { n: 2, label: 'Forecast chart' },
        ],
      },
      steps: [
        { text: 'Open Demand forecast to see work order and hire demand.', mark: 1, button: 'Demand forecast' },
        { text: 'The solid line is past months. The dashed line is the projection.', mark: 2 },
        { text: 'The shaded band is the likely range. A wide band means less certainty.' },
        { text: 'Use it to plan staffing and cars. It is an estimate, not a promise.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I see only one kind of anomaly?',
      steps: ['Open the Anomalies tab.', 'Use the type filter and pick a type.', 'Pick All types to see everything again.'],
      tip: 'The filter only appears when there are at least two types of anomaly.',
    },
    {
      question: 'Which vehicles should I book for service first?',
      steps: ['Open the Maintenance tab.', 'Start at the top, where scores are highest.', 'Click a plate to open its record and book the work.'],
      tip: 'The Fleet servicing list is the source for due and overdue counts.',
    },
    {
      question: 'How do I plan for next quarter?',
      steps: ['Open Demand forecast.', 'Read the dashed line for the coming months.', 'Compare it with the solid line to see the trend.'],
    },
    {
      question: 'Where did the chat go?',
      steps: ['Chat now lives in the assistant button at the bottom right of every page.'],
    },
  ],
  terms: [
    { term: 'Anomaly', meaning: 'A pattern in fleet operations that looks unusual and is flagged for review.' },
    { term: 'Severity', meaning: 'How serious a flag looks: Critical, High or Medium.' },
    { term: 'Urgency score', meaning: 'A number from 0 to 100. Higher means service is more urgent.' },
    { term: 'Forecast range', meaning: 'The shaded band around the projection showing likely low and high values.' },
  ],
  watchOut: [
    'These are hints, not decisions. Always check the facts before you act.',
    'If a tab says it could not load, press Retry. An empty list does not always mean all is well.',
    'Forecasts need history. With little data the chart may say there is nothing to project.',
  ],
};
