/**
 * The "Real or AI?" web game's export contract with heliosgroup.ai (the website's docs/real-or-ai/HUB-HANDOFF.md §2.2,
 * copied exactly), and the checks the website runs on every day it imports (§2.4). The export drops a day that fails
 * them (the site would skip it anyway); the tests run every exported day through them.
 */

export type RoaTruth = 'real' | 'ai';

/** What the reveal pays off with (the Story's payoff). */
export type RoaPayoff = 'effort' | 'prompt' | 'camera' | 'origin';

/** The camera card (real) or the origin card (AI): a small heading and up to three rows. */
export type RoaReceipt = { head: string; rows: string[] };

export type RoaReveal = {
  payoff: RoaPayoff;
  /** `effort` only: what it took (real) or would have taken (AI) to get the shot. ≤ 10 words, ≤ 70 chars. */
  line?: string;
  /** `prompt` only: the prompt that made the image, ≤ 25 words. Shown under the heading "The prompt". */
  prompt?: string;
  /** `camera` and `origin` only: the card, already worded. */
  receipt?: RoaReceipt;
  /** ≤ 60 chars. Real: "place, year · credit". AI: the model or source. */
  proof: string;
};

export type HubRoaImage = {
  /**
   * Stable and unique forever; never reused on another day. Opaque: the site sends it to the browser as the question
   * id, so it must not carry the truth, the source or the pool key's wording (a random id per game image, e.g. "g_3f9a…").
   */
  id: string;
  /** 1..5: the order in the game. */
  position: number;
  image: {
    /**
     * A public https URL that lives as long as the day (archive play), path opaque: nothing in it (or in the file)
     * may tell real from AI. A JPEG re-encoded by the Hub with no EXIF, XMP, ICC or C2PA, at one size for every image.
     */
    url: string;
    width: number;
    height: number;
    /** Where the subject is (0–1). Optional; `subject` wins when both are sent. */
    focus?: { x: number; y: number };
    /**
     * The main subject's bounding box, as fractions of the image (0–1): left, top, width, height. The site crops the
     * picture to its frame so this box sits as close to the middle as the picture's edges allow. Optional but
     * strongly recommended: without it the site centres on `focus`, then on the middle of the picture.
     */
    subject?: { x: number; y: number; w: number; h: number };
  };
  truth: RoaTruth;
  reveal: RoaReveal;
};

export type HubRoaDay = {
  /** 1 on the game's launch day, then +1 per day. Never reused. Its own numbering, apart from Smarter Than AI. */
  dayNumber: number;
  /** The New York calendar date this day is played (YYYY-MM-DD). */
  nyDate: string;
  images: HubRoaImage[]; // exactly 5, positions 1..5
};

export type HubRoaExport = { days: HubRoaDay[] };

/* ── The website's import checks (§2.4) ──────────────────────────────── */

export const ROA_GAME_SIZE = 5;
const PAYOFFS: readonly string[] = ['effort', 'prompt', 'camera', 'origin'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const posInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;
const unit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

/** What is wrong with one image's reveal for its truth (§2.4); [] when the website would take it. */
export function revealProblems(truth: unknown, r: unknown): string[] {
  if (!isObj(r)) return ['reveal: missing'];
  const out: string[] = [];
  if (typeof r.payoff !== 'string' || !PAYOFFS.includes(r.payoff)) out.push(`reveal.payoff: ${String(r.payoff)}`);
  if (typeof r.proof !== 'string' || r.proof.length < 1 || r.proof.length > 60) out.push('reveal.proof: must be 1–60 characters');
  if (r.payoff === 'effort' && (typeof r.line !== 'string' || r.line.length < 1 || r.line.length > 70)) out.push('reveal.line: an effort payoff needs a line of 1–70 characters');
  if (r.payoff === 'prompt' && (truth !== 'ai' || !filled(r.prompt))) out.push('reveal.prompt: a prompt payoff needs an AI image and a prompt');
  if (r.payoff === 'camera' && truth !== 'real') out.push('reveal.payoff: camera only on a real image');
  if (r.payoff === 'origin' && truth !== 'ai') out.push('reveal.payoff: origin only on an AI image');
  if (r.receipt !== undefined) {
    const rc = r.receipt;
    if (!isObj(rc) || !filled(rc.head) || !Array.isArray(rc.rows) || !rc.rows.every(filled)) out.push('reveal.receipt: needs a head and non-empty rows');
  }
  return out;
}

/**
 * What is wrong with one exported day (§2.4); [] when the website would import it. `idsElsewhere`: ids already used
 * on other days (an id is never reused).
 */
/** A subject box: x, y, w, h numbers, w and h above 0, inside 0–1. */
const boxOk = (b: unknown): boolean => {
  if (!b || typeof b !== 'object') return false;
  const { x, y, w, h } = b as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) return false;
  const [bx, by, bw, bh] = [x, y, w, h] as number[];
  return bx! >= 0 && by! >= 0 && bw! > 0 && bh! > 0 && bx! + bw! <= 1 + 1e-9 && by! + bh! <= 1 + 1e-9;
};

export function roaDayProblems(day: unknown, idsElsewhere: ReadonlySet<string> = new Set()): string[] {
  if (!isObj(day)) return ['day: not an object'];
  const out: string[] = [];
  if (!posInt(day.dayNumber)) out.push(`dayNumber: ${String(day.dayNumber)}`);
  if (typeof day.nyDate !== 'string' || !ISO.test(day.nyDate)) out.push(`nyDate: ${String(day.nyDate)}`);
  const images = Array.isArray(day.images) ? day.images : null;
  if (!images || images.length !== ROA_GAME_SIZE) return [...out, `images: exactly ${ROA_GAME_SIZE} needed`];
  const ids = new Set<string>();
  const urls = new Set<string>();
  const positions = new Set<number>();
  for (const [i, im] of images.entries()) {
    const at = `images[${i}]`;
    if (!isObj(im)) {
      out.push(`${at}: not an object`);
      continue;
    }
    if (!filled(im.id)) out.push(`${at}.id: empty`);
    else if (ids.has(im.id as string)) out.push(`${at}.id: repeated on the day`);
    else if (idsElsewhere.has(im.id as string)) out.push(`${at}.id: already used on another day`);
    else ids.add(im.id as string);
    if (!posInt(im.position) || (im.position as number) > ROA_GAME_SIZE || positions.has(im.position as number)) out.push(`${at}.position: ${String(im.position)}`);
    else positions.add(im.position as number);
    const img = isObj(im.image) ? im.image : null;
    if (!img) out.push(`${at}.image: missing`);
    else {
      let https = false;
      try {
        https = typeof img.url === 'string' && new URL(img.url).protocol === 'https:';
      } catch {
        https = false;
      }
      if (!https) out.push(`${at}.image.url: not https`);
      else if (urls.has(img.url as string)) out.push(`${at}.image.url: shared with another image`);
      else urls.add(img.url as string);
      if (!posInt(img.width) || !posInt(img.height)) out.push(`${at}.image: width and height must be positive integers`);
      if (img.focus !== undefined && !(isObj(img.focus) && unit(img.focus.x) && unit(img.focus.y))) out.push(`${at}.image.focus: x and y must be 0–1`);
      if (img.subject !== undefined && !boxOk(img.subject)) out.push(`${at}.image.subject: a non-empty box inside 0–1`);
    }
    if (im.truth !== 'real' && im.truth !== 'ai') out.push(`${at}.truth: ${String(im.truth)}`);
    out.push(...revealProblems(im.truth, im.reveal).map((p) => `${at}.${p}`));
  }
  return out;
}
