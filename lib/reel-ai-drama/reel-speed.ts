import { withReelSpeed } from '@/lib/explainers/reel-speed';
import { fitForDelivery } from '@/lib/reel-ai-drama/render/video';
import type { ArtifactStore } from '@/lib/explainers/storage';

/** Every AI Drama reel plays at 1.1× (Lucas, 2026-12-16): picture and voice together, pitch kept. */
export const DRAMA_REEL_SPEED = 1.1;

/**
 * The AI Drama store with the speed rule (lib/explainers/reel-speed.ts): `video.mp4` and a revision's
 * `video.rev<id>.mp4` are sped up before they are stored, then re-fitted under the upload cap (the speed pass
 * re-encodes, so a reel fitted before it could grow past the cap). The project folder keeps the 1× render.
 */
export function withDramaReelSpeed(store: ArtifactStore): ArtifactStore {
  return withReelSpeed(store, { speed: DRAMA_REEL_SPEED, after: (file) => void fitForDelivery(file) });
}
