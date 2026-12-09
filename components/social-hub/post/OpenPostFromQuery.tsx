'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { hubBaseOf } from '@/lib/social-hub/links';

// Back restores the list from the router's cache, slot included, so this mounts again: open each post once.
const opened = new Set<string>();

/**
 * A hub list reached with `?open=<post id>` (a post's own address redirects there, migration 3): open the post in
 * the drawer over it, as a click would. The list's own entry loses `?open=` and the drawer is pushed on top, so
 * closing it is the ordinary Back. Rendered by the drawer slot only on such visits, so other visits never load it.
 */
export function OpenPostFromQuery({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    if (opened.has(id)) return;
    opened.add(id);
    const path = window.location.pathname;
    const rest = new URLSearchParams(window.location.search);
    rest.delete('open');
    const from = `${path}${rest.size ? `?${rest}` : ''}`;
    window.history.replaceState(window.history.state, '', from);
    router.push(`${hubBaseOf(path)}/post/${encodeURIComponent(id)}?from=${encodeURIComponent(from)}`, { scroll: false });
  }, [id, router]);
  return null;
}
