import { REEL_LOUDNESS } from '@/lib/reels/loudness';

/**
 * Which stored AI Drama reels the one-off re-level (scripts/reel_ai_drama_relevel.ts, Lucas 2026-12-17) touches: unposted
 * reels whose stored video isn't at the shared master (-13 LUFS). Posted or mid-publishing reels are never touched, and a
 * reel whose backup already exists was done before. Pure.
 */

/** The backup kept beside the stored video before it is overwritten. */
export const RELEVEL_BACKUP = 'video.pre-loudness.mp4';
/** Close enough to the target that the reel is left alone (LU). */
export const RELEVEL_TOLERANCE = 0.5;

export type RelevelRow = { published: boolean; publishing: boolean; backupExists: boolean; lufs: number | null };
export type RelevelDecision = 'relevel' | 'skip:posted' | 'skip:publishing' | 'skip:done' | 'skip:at-target' | 'skip:unmeasured';

export function relevelDecision(r: RelevelRow, target: number = REEL_LOUDNESS.I): RelevelDecision {
  if (r.published) return 'skip:posted';
  if (r.publishing) return 'skip:publishing';
  if (r.backupExists) return 'skip:done';
  if (r.lufs == null || !Number.isFinite(r.lufs)) return 'skip:unmeasured';
  if (Math.abs(r.lufs - target) <= RELEVEL_TOLERANCE) return 'skip:at-target';
  return 'relevel';
}

/** Where the backup goes: beside the stored video. */
export function backupKeyFor(videoKey: string): string {
  const at = videoKey.lastIndexOf('/');
  return at < 0 ? RELEVEL_BACKUP : `${videoKey.slice(0, at)}/${RELEVEL_BACKUP}`;
}

/** The SQL for the candidates: every ok job of a live pitch with a stored video, and whether it was posted or is posting. */
export const RELEVEL_CANDIDATES_SQL = `
SELECT j.id::text AS job_id, p.title,
       (SELECT a.storage_path FROM reel_ai_drama.artifacts a
         WHERE a.job_id = j.id AND a.kind = 'video' AND a.storage_location = 'bucket' ORDER BY a.seq DESC LIMIT 1) AS video,
       EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.publish_attempts pa ON pa.content_item_id = ci.id
                WHERE ci.vertical = 'reel_ai_drama' AND ci.native_ref = j.id::text AND pa.status = 'published') AS published,
       EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.schedule s ON s.content_item_id = ci.id
                WHERE ci.vertical = 'reel_ai_drama' AND ci.native_ref = j.id::text AND s.status = 'publishing') AS publishing
  FROM reel_ai_drama.jobs j
  JOIN reel_ai_drama.pitches p ON p.id = j.pitch_id
 WHERE j.status = 'ok' AND p.status NOT IN ('killed', 'retired')
 ORDER BY j.seq DESC`;
