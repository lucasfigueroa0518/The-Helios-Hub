'use client';

import { PostLink } from '@/components/social-hub/nav/PostLink';
import { fromHubMedia, Ghost } from '@/components/ui/media-base';
import { MediaFrame } from '@/components/ui/MediaFrame';
import type { HubPost } from '@/lib/social-hub/types';
import { displayName } from '@/lib/social-hub/views/format';

/**
 * A Today's Content card's media: the design system's media frame (DECISIONS.md 5, 6, 8). Video plays muted on hover
 * and the speaker turns sound on; slides and story frames get arrows and dots; on touch a tap plays or pauses and a
 * swipe changes the slide. Clicking the media opens the post in the drawer (PostLink, prefetched on intent).
 */
export function CardMedia({ post }: { post: HubPost }) {
  const media = fromHubMedia(post.media, { making: post.status === 'generating' });
  const open = (children: React.ReactNode) => <PostLink id={post.id} className="hx-media__open" decorative>{children}</PostLink>;
  // A made post whose media isn't stored here: say there's no preview, not "Not made yet".
  if (media.kind === 'none' && media.state === 'idle') {
    return <div className={`hx-media hx-media--none${post.format === 'feed' ? ' hx-media--feed' : ''}`}>{open(<Ghost state="idle" title={displayName(post)} label="No preview" />)}</div>;
  }
  return (
    <MediaFrame
      media={media}
      shape={post.format === 'feed' ? 'feed' : 'tall'}
      title={displayName(post)}
      open={open}
    />
  );
}
