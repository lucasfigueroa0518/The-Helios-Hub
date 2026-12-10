import { onPoolPage } from '@/components/content-type/pool/pool-data';
import { findPost, type HubDataset } from '@/lib/social-hub/dataset';
import { parseHubId } from '@/lib/social-hub/ids';
import { PREVIEW_BASE } from '@/lib/social-hub/links';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { safeFrom } from '@/lib/social-hub/views/nav';

/**
 * Posts open in the drawer only (planning/Design System/migration-03-drawer-only.md): a post's own address
 * sends you to a list with the post open over it.
 * - From a list (`from`): that list. A type page opens its side panel (`?post=`), a hub page its drawer (`?open=`).
 * - No `from`: the post's type page when the post is on it, else the hub's Content page.
 */
export function postLanding(dataset: HubDataset, base: string, rawId: string, rawFrom: string | undefined, now: Date): string {
  const id = decodeURIComponent(rawId);
  const post = parseHubId(id) ? findPost(dataset, id) : null;
  const preview = base === PREVIEW_BASE;
  const typePath = post ? (preview ? (post.vertical === 'reels' ? null : `${base}/type/${post.vertical}`) : verticalInfo(post.vertical).href) : null;
  const onType = post != null && typePath != null && onPoolPage(post, now);
  const origin = safeFrom(base, rawFrom);
  const isTypePage = (path: string) => path.startsWith(`${base}/type/`) || (!preview && !path.startsWith(`${base}/`) && path !== base && !path.startsWith(`${base}?`));
  const withParam = (path: string, key: 'post' | 'open') => {
    const [p, q = ''] = path.split('?');
    const params = new URLSearchParams(q);
    params.delete('post');
    params.delete('open');
    params.set(key, id);
    return `${p}?${params.toString()}`;
  };
  if (origin) {
    if (!isTypePage(origin)) return withParam(origin, 'open');
    if (onType) return withParam(origin, 'post');
  }
  if (onType && typePath) return withParam(typePath, 'post');
  return withParam(base, 'open');
}
