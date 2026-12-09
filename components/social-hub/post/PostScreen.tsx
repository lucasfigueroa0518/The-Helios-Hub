import { Breadcrumbs } from '@/components/social-hub/nav/Breadcrumbs';
import { PostDrawer } from '@/components/social-hub/post/PostDrawer';
import { PostView } from '@/components/social-hub/post/PostView';
import { EmptyState } from '@/components/ui/parts';
import { findPost, type HubDataset } from '@/lib/social-hub/dataset';
import { parseHubId } from '@/lib/social-hub/ids';
import { displayName } from '@/lib/social-hub/views/format';
import { postCrumbs, safeFrom } from '@/lib/social-hub/views/nav';
import { offerer } from '@/lib/social-hub/views/offer';

function lookup(dataset: HubDataset, rawId: string) {
  const id = decodeURIComponent(rawId);
  return parseHubId(id) ? findPost(dataset, id) : null;
}

/** The same post over the list it was opened from (intercepted route). */
export function PostDrawerScreen({ dataset, base, id, from, now }: { dataset: HubDataset; base: string; id: string; from: string | undefined; now: Date }) {
  const post = lookup(dataset, id);
  const origin = safeFrom(base, from);
  const name = post ? displayName(post) : 'Post';
  return (
    <PostDrawer title={name} crumbs={<Breadcrumbs crumbs={postCrumbs(base, origin, name)} />}>
      {post ? (
        <PostView post={post} o={offerer(dataset, now)} dataset={dataset} />
      ) : (
        <div className="hx"><EmptyState title="This post isn’t in the hub any more">It may have been removed from its pipeline.</EmptyState></div>
      )}
    </PostDrawer>
  );
}
