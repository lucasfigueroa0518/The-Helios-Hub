import { createGraph, type InstagramContainerOps } from '@/lib/instagram/graph';

export { metaConfigured, type ContainerStatus, type PublishingLimit } from '@/lib/instagram/graph';

/**
 * Instagram carousel publishing: one image (or video) container per slide
 * (`is_carousel_item`), one CAROUSEL parent with the caption, then the shared
 * status poll and `media_publish` (lib/instagram/graph.ts).
 *
 * A plain single-image feed post (Wild Card photo posts, planning/Wild Card/hub-contract.md D):
 * one image container with the caption and no `is_carousel_item`, then the same status poll and
 * `media_publish`. The carousel calls are unchanged by it.
 *
 * Everything goes through `CarouselMetaClient` so the publish job runs
 * offline in tests against a stub.
 */
export interface CarouselMetaClient extends InstagramContainerOps {
  createImageItem(imageUrl: string): Promise<string>;
  /** A video slide (MD-LFD D19): `media_type=VIDEO` + `is_carousel_item`; the caller polls it to FINISHED before the parent. */
  createVideoItem?(videoUrl: string): Promise<string>;
  createCarousel(children: string[], caption: string, locationId?: string): Promise<string>;
  /** A single-image post: `image_url` + `caption`, no `media_type`, no `is_carousel_item`. The caller polls it to FINISHED, then publishes it. */
  createImagePost?(imageUrl: string, caption: string): Promise<string>;
}

export function createLiveCarouselClient(fetchImpl: typeof fetch = fetch): CarouselMetaClient {
  const { call, igUserId, ops } = createGraph(fetchImpl);
  return {
    ...ops,
    async createImageItem(imageUrl) {
      const body = await call<{ id?: string }>('POST', `/${igUserId}/media`, { image_url: imageUrl, is_carousel_item: 'true' });
      if (!body.id) throw new Error('Meta created no carousel item id.');
      return body.id;
    },
    async createVideoItem(videoUrl) {
      const body = await call<{ id?: string }>('POST', `/${igUserId}/media`, { media_type: 'VIDEO', video_url: videoUrl, is_carousel_item: 'true' });
      if (!body.id) throw new Error('Meta created no carousel video item id.');
      return body.id;
    },
    async createCarousel(children, caption, locationId) {
      const body = await call<{ id?: string }>('POST', `/${igUserId}/media`, {
        media_type: 'CAROUSEL',
        children: children.join(','),
        caption,
        ...(locationId ? { location_id: locationId } : {}),
      });
      if (!body.id) throw new Error('Meta created no carousel container id.');
      return body.id;
    },
    async createImagePost(imageUrl, caption) {
      const body = await call<{ id?: string }>('POST', `/${igUserId}/media`, { image_url: imageUrl, caption });
      if (!body.id) throw new Error('Meta created no image container id.');
      return body.id;
    },
  };
}
