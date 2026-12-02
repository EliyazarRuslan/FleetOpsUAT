/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PHONE_HELP_LINKS, PHONE_RECIPES, PHONE_TOUR } from '../_content/phone';
import PhonePage from './page';

afterEach(cleanup);

describe('/guide/phone', () => {
  it('links to the built-in phone guides', () => {
    render(<PhonePage />);
    for (const l of PHONE_HELP_LINKS) {
      expect(screen.getByRole('link', { name: new RegExp(l.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toHaveAttribute('href', l.href);
    }
    expect(screen.getByText(/best opened on your phone/i)).toBeInTheDocument();
  });

  it('renders every phone tour in a phone frame, and the recipes', () => {
    render(<PhonePage />);
    for (const t of PHONE_TOUR) expect(screen.getByRole('heading', { name: t.heading })).toBeInTheDocument();
    expect(document.querySelectorAll('.ug-shot[data-kind="phone"]')).toHaveLength(PHONE_TOUR.length);
    for (const r of PHONE_RECIPES) expect(screen.getByText(r.question)).toBeInTheDocument();
  });

  it('keeps every id on the page unique', () => {
    render(<PhonePage />);
    const ids = Array.from(document.querySelectorAll('[id]')).map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
