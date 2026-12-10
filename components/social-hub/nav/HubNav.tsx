'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useTransition, type ComponentProps, type MouseEvent, type ReactNode } from 'react';

/**
 * Hub navigation without full reloads (REVISIONS G11): every control changes
 * the URL through the router inside one transition, keeps the scroll
 * position, and dims the page while the server renders the new view.
 */

type Go = (href: string, opts?: { history?: 'push' | 'replace'; scroll?: boolean }) => void;

type Nav = { isPending: boolean; go: Go; latest: () => URLSearchParams };

const NavContext = createContext<Nav | null>(null);

function committedUrl(): URL | null {
  return typeof window === 'undefined' ? null : new URL(window.location.href);
}

/**
 * Fold a click into the navigation still in flight. Hrefs are built from the
 * params the page last rendered with, so a second click before the first
 * lands would drop the first. What this href changes against the committed
 * URL is applied on top of the pending one instead.
 */
export function mergeIntoPending(href: string, committed: string, pending: string | null, origin = 'http://x'): string {
  if (!pending) return href;
  const next = new URL(href, origin);
  const cur = new URL(committed, origin);
  const pend = new URL(pending, origin);
  if (next.pathname !== cur.pathname || pend.pathname !== cur.pathname) return href;
  const out = new URLSearchParams(pend.search);
  const keys = new Set([...next.searchParams.keys(), ...cur.searchParams.keys()]);
  for (const key of keys) {
    const want = next.searchParams.get(key);
    if (want === cur.searchParams.get(key)) continue;
    if (want == null) out.delete(key);
    else out.set(key, want);
  }
  const text = out.toString();
  return text ? `${cur.pathname}?${text}` : cur.pathname;
}

export function HubNavProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!isPending) pending.current = null;
  }, [isPending]);
  const go = useCallback<Go>((href, opts = {}) => {
    const now = committedUrl();
    const committed = now ? `${now.pathname}${now.search}` : href;
    const target = mergeIntoPending(href, committed, pending.current);
    // Same place as the navigation in flight (or, idle, where we already are): a repeat click, not a new request.
    if (target === (pending.current ?? committed)) return;
    pending.current = target;
    startTransition(() => {
      if (opts.history === 'push') router.push(target, { scroll: opts.scroll ?? false });
      else router.replace(target, { scroll: opts.scroll ?? false });
    });
  }, [router]);
  const latest = useCallback(() => {
    const now = committedUrl();
    return new URLSearchParams(new URL(pending.current ?? (now ? now.href : '/'), 'http://x').search);
  }, []);
  const value = useMemo(() => ({ isPending, go, latest }), [isPending, go, latest]);
  return (
    <NavContext.Provider value={value}>
      <div className="sh__inner" data-pending={isPending ? '' : undefined} aria-busy={isPending || undefined}>
        {children}
      </div>
    </NavContext.Provider>
  );
}

export function useHubNav(): Nav {
  const ctx = useContext(NavContext);
  const router = useRouter();
  return ctx ?? {
    isPending: false,
    go: (href, opts = {}) => (opts.history === 'push' ? router.push(href, { scroll: opts.scroll ?? false }) : router.replace(href, { scroll: opts.scroll ?? false })),
    latest: () => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search),
  };
}

/** The current URL's params, and a way to change some of them (null removes; empty values are dropped). */
export function useHubParams() {
  const search = useSearchParams();
  const pathname = usePathname() ?? '';
  const { go, isPending, latest } = useHubNav();
  const hrefWith = useCallback((changes: Record<string, string | null>, path = pathname) => {
    const next = new URLSearchParams(search?.toString() ?? '');
    for (const [key, value] of Object.entries(changes)) {
      if (value == null || value === '') next.delete(key);
      else next.set(key, value);
    }
    const text = next.toString();
    return text ? `${path}?${text}` : path;
  }, [pathname, search]);
  const set = useCallback((changes: Record<string, string | null>, history: 'push' | 'replace' = 'replace') => go(hrefWith(changes), { history }), [go, hrefWith]);
  return { params: search, pathname, hrefWith, set, isPending, latest };
}

function plainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;
}

/** A hub link that keeps the scroll position and shows the page as pending; cmd-click still opens a tab. */
export function HubLink({ href, history = 'push', onClick, ...rest }: ComponentProps<typeof Link> & { href: string; history?: 'push' | 'replace' }) {
  const { go } = useHubNav();
  return (
    <Link
      {...rest}
      href={href}
      scroll={false}
      onClick={(event) => {
        onClick?.(event);
        if (!plainClick(event)) return;
        event.preventDefault();
        go(href, { history });
      }}
    />
  );
}
