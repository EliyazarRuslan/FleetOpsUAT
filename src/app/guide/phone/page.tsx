import type { Metadata } from 'next';
import { PagerLink } from '../_components/PagerLink';
import { PhoneArticle } from '../_components/PhoneArticle';
import { BASICS_PAGE, GLOSSARY_PAGE, PHONE_PAGE } from '../_content/pages';

export const metadata: Metadata = {
  title: 'Phone app · User Guide · FleetOps',
  description: PHONE_PAGE.blurb,
};

export default function PhonePage() {
  return (
    <div className="ug-page">
      <PhoneArticle />
      <nav className="ug-pager" aria-label="More pages">
        <PagerLink href={BASICS_PAGE.path} title={BASICS_PAGE.title} dir="prev" />
        <PagerLink href={GLOSSARY_PAGE.path} title={GLOSSARY_PAGE.title} dir="next" />
      </nav>
    </div>
  );
}
