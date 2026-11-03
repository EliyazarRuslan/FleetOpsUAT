'use client';

import Pagination, { type PaginationProps } from './Pagination';

/**
 * Legacy name for the shared numbered pager — renders `Pagination` with the
 * same props. New code imports `Pagination` directly.
 */
export default function TablePager(props: PaginationProps) {
  return <Pagination {...props} />;
}
