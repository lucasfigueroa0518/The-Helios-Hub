// The close's call to action (Lucas, 2026-11-28): one line from this bank ends every reel. Code picks
// it per job (job.ts assignCta) and writes it as frame 8's line in SCRIPT.md, so the reel's voice says it
// and the captions show it (the close graphic draws only the logo and "AI 101"). The director never
// writes or changes it. Adding a line is one edit here. No imports: close.js loads this in the browser.

/**
 * The lines (Lucas, 2026-11-29: conversational, since the voice says them; "Caption for more" dropped). The voice
 * says the line and the captions show it; the close graphic does not write it. Reels take them in turn (pickCta).
 */
export const CTA_BANK = [
  'Keep learning in the caption',
  'Want to learn more? See the caption',
  'Want the full picture? Check the caption',
  'Use the prompt in the caption to keep learning',
];

/** Any other emoji or pictograph, never spoken. */
const PICTOGRAPH = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu;

/** The line as the voice says it: no emoji, no trailing space. */
export function spokenCta(line) {
  return String(line ?? '').replace(PICTOGRAPH, '').replace(/\s+/g, ' ').trim();
}

const fold = (s) => spokenCta(s).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();

/** The bank line `text` is (shown or spoken, case and punctuation aside), or null. */
export function ctaLine(text) {
  const want = fold(text);
  return want ? (CTA_BANK.find((l) => fold(l) === want) ?? null) : null;
}

/** A 32-bit FNV-1a hash of `seed`: the same seed, the same number, on every machine. */
function hash(seed) {
  let h = 0x811c9dc5;
  for (const ch of String(seed ?? '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The line for a reel. A whole-number seed (the job's seq, the order reels were queued in) takes the bank in turn,
 * so reels rendered side by side never collide and every line comes round (Lucas, 2026-11-29: "Those closes need to
 * rotate"). Any other seed (a project folder with no job) is hashed: the same seed, the same line.
 */
export function pickCta(seed, { bank = CTA_BANK } = {}) {
  const lines = [...new Set(bank)];
  if (!lines.length) throw new Error('the CTA bank is empty');
  const n = /^\d+$/.test(String(seed ?? '')) ? Number(seed) : null;
  return lines[(n !== null && Number.isFinite(n) ? n : hash(seed)) % lines.length];
}
