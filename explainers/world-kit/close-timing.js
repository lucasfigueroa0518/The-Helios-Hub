// The close's timing and sound (Explainers 3.3, EX3-95; narrated with a call to action, Lucas
// 2026-11-28), shared by the close itself (close.js, in the browser) and the Node tools that pace,
// write and check it. No imports.
//
// The Helios logo animates in at the centre of the screen, "AI 101" writes itself beneath it in the
// kit's print handwriting, then the voice says the reel's call to action (cta-bank.js), shown only in
// the captions (Lucas, 2026-11-29). The voice waits for the logo and "AI 101" (pace.mjs leads frame
// 8's line by `voiceAt`), and the frame lasts the voice plus `hold`, never less than `minDuration`.

export const CLOSE = {
  /** The shortest close, in seconds. */
  minDuration: 4.0,
  /** The still hold after the voice's last word (pace.mjs: duration = max(minDuration, voice + hold)). */
  hold: 1.0,
  /** The logo scales in over these seconds, overshooting a little and settling. */
  logoIn: [0, 0.4],
  /** "AI 101" starts and finishes writing. */
  write: [0.45, 1.25],
  /** Where the voice starts: silence is put in front of frame 8's line so it lands here. */
  voiceAt: 1.3,
};

const r3 = (n) => Math.round(n * 1000) / 1000;

/** The close's length for a voice `voice` seconds long (its lead included); the minimum with none. */
export function closeDuration(voice) {
  const v = Number.isFinite(voice) && voice > 0 ? voice : 0;
  return r3(Math.max(CLOSE.minDuration, v + CLOSE.hold));
}

/**
 * The close's sound events (frame seconds), written to its events file by frames.mjs writeClose.
 * The whoosh and the sting land on the logo, the pencil under "AI 101", all before the voice.
 */
export const CLOSE_EVENTS = [
  { t: 0.28, kind: 'whoosh' },
  { t: 0.36, kind: 'sting' },
  { t: CLOSE.write[0], kind: 'foley', what: 'pencil writing', dur: r3(CLOSE.write[1] - CLOSE.write[0]) },
];
