import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import NextAuth from 'next-auth';

import { authConfig } from '@/auth.config';
import {
  HELIOS_START_HEADER,
  HELIOS_TRACE_HEADER,
} from '@/lib/observability/trace-headers';
import { HUB_TIMING_HEADER, isTimedHubPath } from '@/lib/social-hub/server-timing-path';

const { auth } = NextAuth(authConfig);

function isStaticAsset(pathname: string): boolean {
  // public/dashboards/* shares the /dashboards URL prefix with App Router pages.
  // Those files must not go through auth redirects (Image optimizer / <img> / fonts).
  return /\.(?:png|jpe?g|gif|webp|svg|ico|otf|ttf|woff2?|pdf|txt|map)$/i.test(pathname);
}

function isPublicPath(pathname: string): boolean {
  if (pathname === '/') return true;
  if (isStaticAsset(pathname)) return true;
  // Client dashboard links (token-gated in app code; no Auth.js session required).
  if (pathname.startsWith('/d/')) return true;
  if (pathname.startsWith('/dashboards/d/')) return true;
  // Deck PDFs are gated by project access_token, not Auth.js session.
  if (pathname.startsWith('/api/dashboards/deck/')) return true;
  if (pathname.startsWith('/api/auth')) return true;
  if (pathname === '/api/health') return true;
  // Keep-warm calls from GitHub Actions: Bearer HUB_WARM_TOKEN, checked in the route.
  if (pathname === '/api/cron/warm') return true;
  if (pathname === '/api/webhooks/resend') return true;
  if (pathname === '/api/webhooks/agentmail') return true;
  if (pathname === '/api/webhooks/gcp-billing') return true;
  if (pathname.startsWith('/api/public/sender-headshots/')) return true;
  // The web game export: Bearer HUB_GAME_EXPORT_TOKEN, checked in the route.
  if (pathname === '/api/public/trivia-game/days') return true;
  // The "Real or AI?" web game export: the same token, checked in the route.
  if (pathname === '/api/public/real-or-ai-game/days') return true;
  // Counted RSVP redirect for the public events calendar (Resource Tracker RT-2): no session, ever.
  if (pathname.startsWith('/api/public/go/rsvp/')) return true;
  // Private reel review. The token in the path is the gate. No Auth.js session.
  if (pathname.startsWith('/watch/')) return true;
  if (pathname.startsWith('/api/watch/')) return true;
  // Local carousel template review (same as /social/render: no Auth.js session).
  if (pathname === '/api/social/template-reviews') return true;
  // Local meme lab while Google sign-in is down. Production still requires a session.
  if (
    process.env.NODE_ENV === 'development'
    && (pathname === '/memes' || pathname.startsWith('/memes/') || pathname.startsWith('/api/memes'))
  ) return true;
  // Local News Ranker lab (planning/MD-LFD Revisions), the same rule. Production requires a session.
  if (
    process.env.NODE_ENV === 'development'
    && (pathname === '/news-ranker' || pathname.startsWith('/news-ranker/') || pathname.startsWith('/api/news-ranker'))
  ) return true;
  // Local Real Case lab (planning/Real Case Reels RC-10), the same rule. Production requires a session.
  if (
    process.env.NODE_ENV === 'development'
    && (pathname === '/real-case' || pathname.startsWith('/real-case/') || pathname.startsWith('/api/real-case'))
  ) return true;
  // Design system gallery (planning/Design System): open locally for review; production requires a session.
  if (process.env.NODE_ENV === 'development' && (pathname === '/design' || pathname.startsWith('/design/'))) return true;
  // Local personality lab, the same rule. Production requires a session.
  if (
    process.env.NODE_ENV === 'development'
    && (pathname === '/personality' || pathname.startsWith('/personality/') || pathname.startsWith('/api/personality'))
  ) return true;
  return false;
}

function isProtectedPage(pathname: string): boolean {
  if (isStaticAsset(pathname)) return false;
  return pathname === '/hub'
    || pathname === '/design'
    || pathname.startsWith('/design/')
    || pathname.startsWith('/hub/')
    || pathname.startsWith('/campaigns/')
    || pathname === '/events'
    || pathname.startsWith('/events/')
    || pathname === '/dashboards'
    || (pathname.startsWith('/dashboards/') && !pathname.startsWith('/dashboards/d/'))
    || pathname === '/trello'
    || pathname.startsWith('/trello/')
    || pathname === '/reels'
    || pathname.startsWith('/reels/')
    || pathname === '/seo'
    || pathname.startsWith('/seo/')
    || pathname === '/traffic'
    || pathname.startsWith('/traffic/')
    || pathname === '/explainers'
    || pathname.startsWith('/explainers/')
    || pathname === '/reel-ai-drama'
    || pathname.startsWith('/reel-ai-drama/')
    || pathname === '/reels'
    || pathname.startsWith('/reels/')
    || pathname === '/stories'
    || pathname.startsWith('/stories/')
    // SS-1: the three Stories-format type pages.
    || pathname === '/morning-download'
    || pathname.startsWith('/morning-download/')
    || pathname === '/ai-trivia'
    || pathname.startsWith('/ai-trivia/')
    || pathname === '/real-or-ai'
    || pathname.startsWith('/real-or-ai/')
    || pathname === '/carousels'
    || pathname.startsWith('/carousels/')
    || pathname === '/field-notes'
    || pathname.startsWith('/field-notes/')
    || pathname === '/wild-card'
    || pathname.startsWith('/wild-card/')
    || pathname === '/last-few-days'
    || pathname.startsWith('/last-few-days/')
    || pathname === '/ai-events'
    || pathname.startsWith('/ai-events/')
    || pathname === '/memes'
    || pathname.startsWith('/memes/')
    || pathname === '/real-case'
    || pathname.startsWith('/real-case/')
    // Social Hub pages (the carousel render preview at /social/render stays as it was).
    || pathname === '/social'
    || (pathname.startsWith('/social/') && !pathname.startsWith('/social/render')
      // The fixture preview has no data and 404s in production builds (Social Hub D10).
      && !(process.env.NODE_ENV !== 'production' && pathname.startsWith('/social/preview')));
}

const authed = auth((req) => {
  const { pathname } = req.nextUrl;

  // Edge config has no session callback — email presence means a valid Auth.js JWT.
  const signedIn = Boolean(req.auth?.user?.email);

  if (pathname.startsWith('/api/')) {
    if (!signedIn) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return forwardRequest(req);
  }

  if (isProtectedPage(pathname) && !signedIn) {
    const login = new URL('/', req.nextUrl.origin);
    return NextResponse.redirect(login);
  }

  return forwardRequest(req);
});

/**
 * Public paths (signed-out home, client dashboard links, /watch, webhooks, static files) never read the session, so they
 * skip Auth.js and its JWT decrypt entirely. Everything else goes through `authed` exactly as before.
 */
export default function middleware(req: NextRequest, ev: NextFetchEvent) {
  if (isPublicPath(req.nextUrl.pathname)) return forwardRequest(req);
  return (authed as unknown as (r: NextRequest, e: NextFetchEvent) => ReturnType<typeof forwardRequest>)(req, ev);
}

/** Trace + start time for Vercel runtime logs; hub pages also get a Server-Timing id. */
function forwardRequest(req: { headers: Headers; nextUrl: { pathname: string } }) {
  const requestHeaders = new Headers(req.headers);
  if (!requestHeaders.has(HELIOS_TRACE_HEADER)) {
    requestHeaders.set(HELIOS_TRACE_HEADER, crypto.randomUUID());
  }
  if (!requestHeaders.has(HELIOS_START_HEADER)) {
    requestHeaders.set(HELIOS_START_HEADER, String(Date.now()));
  }
  if (isTimedHubPath(req.nextUrl.pathname)) {
    requestHeaders.set(HUB_TIMING_HEADER, crypto.randomUUID());
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    '/',
    '/hub/:path*',
    '/campaigns/:path*',
    '/events',
    '/events/:path*',
    '/dashboards',
    '/dashboards/:path*',
    '/trello',
    '/trello/:path*',
    '/reels',
    '/reels/:path*',
    '/seo',
    '/seo/:path*',
    '/traffic',
    '/traffic/:path*',
    '/explainers',
    '/explainers/:path*',
    '/reel-ai-drama',
    '/reel-ai-drama/:path*',
    '/wild-card',
    '/wild-card/:path*',
    '/reels',
    '/reels/:path*',
    '/stories',
    '/stories/:path*',
    '/morning-download',
    '/morning-download/:path*',
    '/ai-trivia',
    '/ai-trivia/:path*',
    '/real-or-ai',
    '/real-or-ai/:path*',
    '/social',
    '/social/:path*',
    '/memes',
    '/memes/:path*',
    '/real-case',
    '/real-case/:path*',
    '/d/:path*',
    '/watch/:path*',
    '/api/:path*',
  ],
};
