'use client';
import { useEffect } from 'react';

/**
 * Sets the browser tab title from the page. For pages that cannot export metadata (the 404 page): Next gives them the
 * site's default title otherwise.
 */
export function DocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return null;
}
