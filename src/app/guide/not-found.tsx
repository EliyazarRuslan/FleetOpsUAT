import Link from 'next/link';
import { OpenSearchButton } from './_components/OpenSearchButton';
import { WELCOME_PAGE } from './_content/pages';

/** Unknown guide page (e.g. /guide/<unknown slug>): stays inside the guide shell. */
export default function GuideNotFound() {
  return (
    <div className="ug-page">
      <header className="ug-intro ug-notfound">
        <p className="ug-kicker">Page not found</p>
        <h1 className="ug-intro-title ug-display">We could not find that guide page.</h1>
        <p className="ug-lead">The link may be old, or the page has moved. Search the guide, or start again from Welcome.</p>
        <div className="ug-notfound-actions">
          <OpenSearchButton className="ug-btn ug-btn-gold" />
          <Link href={WELCOME_PAGE.path} className="ug-btn ug-btn-dark">Go to Welcome</Link>
        </div>
      </header>
    </div>
  );
}
