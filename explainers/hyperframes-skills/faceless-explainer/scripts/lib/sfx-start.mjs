// Where an audio_meta sfx cue starts in reel time.
//
// A cue normally hangs on a frame: it starts at that frame's start + offset_s, and a cue whose
// frame is not mounted is dropped. The premixed events track (each kit's sound.mjs,
// withEventsTrack: source 'host', role 'events') is different: it is mixed in reel time from 0,
// so it starts at offset_s whatever the reel's first frame is. It used to hang on frame 1 alone,
// so every Explainer without the opener (no frame 1, since 2026-11-28) shipped with no event
// sounds at all.

/** True for the premixed events track sound.mjs writes. */
export const isEventsTrack = (cue) => cue?.source === 'host' && cue?.role === 'events';

/**
 * The cue's start in reel time (seconds, rounded to ms), or null when it hangs on a frame that is
 * not mounted. `startOfFrameNumber` maps a frame number to `{ start }`.
 */
export function sfxStart(cue, startOfFrameNumber) {
  const offset = Number(cue?.offset_s ?? 0);
  if (isEventsTrack(cue)) return Math.round(offset * 1000) / 1000;
  const host = cue?.frame != null ? startOfFrameNumber.get(cue.frame) : undefined;
  if (!host) return null;
  return Math.round((host.start + offset) * 1000) / 1000;
}
