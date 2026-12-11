/** Instagram as a comment source, on the shared Graph transport (lib/instagram/graph.ts). Needs instagram_manage_comments. */
import type { GraphCall, IgMediaListing } from '@/lib/instagram/graph';

import type { CommentSource, RawComment } from './types';

const MAX_COMMENT_PAGES = 5;

type CommentPage = { data?: Array<{ id: string; text?: string; username?: string; timestamp?: string }>; paging?: { next?: string } };

export function instagramSource(call: GraphCall, igUserId: string, listing: IgMediaListing): CommentSource {
  let own: string | null | undefined;
  return {
    platform: 'instagram',
    async ownUsername() {
      if (own === undefined) own = (await call<{ username?: string }>('GET', `/${igUserId}`, { fields: 'username' })).username ?? null;
      return own;
    },
    async recentPosts(since) {
      const media = await listing.feedMedia(since);
      return media.map((m) => ({ mediaId: m.id, permalink: m.permalink, caption: m.caption, postedAt: m.timestamp }));
    },
    async comments(mediaId) {
      const out: RawComment[] = [];
      let next: string | null = `/${mediaId}/comments`;
      for (let page = 0; next && page < MAX_COMMENT_PAGES; page += 1) {
        const body: CommentPage = await call('GET', next, next.startsWith('http') ? {} : { fields: 'id,text,username,timestamp', limit: '50' });
        for (const c of body.data ?? []) out.push({ externalId: c.id, author: c.username ?? null, body: c.text ?? '', commentedAt: c.timestamp ?? null });
        next = body.paging?.next ?? null;
      }
      return out;
    },
    async reply(externalId, text) {
      const body = await call<{ id?: string }>('POST', `/${externalId}/replies`, { message: text });
      if (!body.id) throw new Error('Instagram took the reply but returned no id.');
      return body.id;
    },
  };
}
