import { moneyFigure } from '@/explainers/reel-ai-drama/kit/hooks/plan.js';
import { HOOK_IDS, type Asset, type HookBeat, type HookChoice, type HookHeadline, type HookId, type HookLabel, type SourceRef, type VisualsInventory } from '@/lib/reel-ai-drama/types';

/**
 * Which opening hooks a reel may use (ITERATION-12-CONTRACT): assets are the hard rule, meaning decides among what's left.
 * `hookOptions` runs before the director chooses and removes every hook whose asset gate fails. `resolveHook` keeps a valid
 * choice, repairs what it can and replaces what it can't, so a bad choice never reaches a render and a reel is never blocked.
 * Pure: no clock, no model, no files.
 */

export type HookOption = { id: HookId; meaning: string; needs: string; assets: string[]; headlines?: HookHeadline[] };

const MEANING: Record<HookId, string> = {
  flashbulb: 'Fame, pressure, a public moment',
  wall_of_screens: 'Scale: the world watching, a story spreading, or one thing about to take over or go dark',
  lock_on: 'The one person no one noticed',
  rewind: 'It started long ago',
  darkroom: 'Hidden, revealed, a stranger',
  slide_carousel: 'A sequence told step by step: dates, a ladder of figures, who did what then what, building to one turn',
  front_page: 'News, an announcement, a deal, a scandal',
  burn: 'Something literally destroyed or wiped out: a product killed, a company gone. Not for a rivalry, a takeover or a change',
  crime_board: 'Hidden links: people, money, companies and events that turn out to be connected',
  slot: 'A jackpot: a big sum of money landing on a few people',
  decrypt: 'One person the viewer knows, revealed: who was really behind it',
  storm: 'A bidding war: companies piling in, faster and faster, until it is decided',
  versus: 'Two sides head to head: a rivalry, a fight, a showdown',
  tower: 'Something stacked that falls: one piece pulled and the whole thing collapses',
  // The six (2026-12-17, kit/hooks/plan-six.js + templates-six.js; cards in the build notes).
  redacted: 'What was said or written, revealed word by word: a question, a message, a memo line spoken right before the hit',
  deadline: 'Time running out: an ultimatum, a named hour, or a run of steps that ends within days',
  vote: 'Contenders counted down: a bidding war, a ballot, rejections until the survivors take it',
  then_now: 'Small then, huge now: a humble start or figure that became something enormous',
  table: 'One person among many: a dinner, a board or a room, and what the others became to them',
  fork: 'A choice between two futures: an offer turned down, a fight to leave or stay',
  // The scenes (2026-12-18; live since Lucas's yes the same day): each a real lit place with its own sound (kit/hooks/scenes/).
  fight_night: 'Two sides head to head: a rivalry, a lawsuit, a showdown',
  departures: 'Time running out: an ultimatum, a named hour, days running out',
  home_movie: 'Small then, enormous now: a humble start that became something huge',
  coin_toss: 'A choice between two futures: an offer turned down, two roads',
  boardroom: 'Power at the top: a firing, a CEO pushed out, a board coup',
  lock_screen: 'What was written: messages, emails, a leak',
  server_hall: 'Compute and control: chips, outages, a model or product switched off',
  trading_floor: 'Money moving: a valuation, a crash, a huge bet',
  courtroom: 'A lawsuit, testimony, a trial',
  interrogation: 'An investigation: a secret, who was really behind it',
};

const NEEDS: Record<HookId, string> = {
  flashbulb: '3 to 5 sharp photos, all of one person; the charged words freeze the last one',
  wall_of_screens: '5 to 8 images in order: the first is the big centre set the reel opens on (best: a face, logo or product the viewer already knows); each later one powers on the next set outward on its word. A picture on the charged words takes over all 32 sets; with none on them the whole wall goes dark. A later photo of a different person flips the centre sets to them on its word. Labels: free titles only, each changing the centre set to that title on its word (e.g. "ROOM", "731", "UNDER OATH")',
  lock_on: '1 to 4 targets, each locked on its words',
  rewind: '3 or more photos with different dates; the earliest is where the tape lands, on its words',
  darkroom: '1 or 2 prints, each a confirmed photo of a person; the first finishes developing on the charged words',
  slide_carousel: '4 to 7 varied images in story order, each clacking onto the projector screen on its word, all before the charged words; the picture the line lands on goes on the charged words and fills the frame. Labels: free slide titles, each on its word (e.g. "FRIDAY", "FIRED", "MONDAY"; "$12 MILLION", "$30 MILLION"), and a short role for a person (`for`)',
  front_page: '2 to 4 images, each a page landing on its words, under a real headline copied from the list',
  burn: '2 to 4 images with no text in them; each burns through to the next on its words',
  crime_board: '3 to 6 varied images (people, logos, places), each pinned to a cork board on its words with a red string from the last; the charged words pull back to the whole board, every card strung together',
  slot: '3 confirmed photos of people, one person each; the opening words\' dollar figure rolls into place, and the three reels lock one after another into the jackpot on the charged words, each under its name (a role, for a person marked `known: false`)',
  decrypt: '1 sharp confirmed photo of one person; it resolves from coarse blocks to the face, a step on each word, and lands on the charged words with their name',
  storm: '1 place photo first, then 3 to 6 company logos, each a bid landing on its words, then optionally 1 confirmed photo of a person, revealed on the charged words as the bids blast away',
  versus: '2 sides first, each a confirmed photo of one person or a logo (left, then right on its words), then optionally 1 photo of the place between them, opening on its words; the sides slam together on the charged words',
  tower: '5 cards, each a different confirmed person (one photo of one person) or a different logo, stacked bottom to top on their words; on the charged words the card of the person the line names is pulled and the tower falls',
  redacted: '2 or 3 images: first a confirmed photo of the one who said or wrote it, on their name or role; then the other person or picture, on their word; optionally the picture under the document. The words spoken between them and the charged words go under black bars that rip off word by word. Labels: a short role for each person (`for`), then optionally one free label, the document header (e.g. "ONE QUESTION")',
  deadline: '2 or 3 photos: the one who set it, on their name or role; the one under it, on their word; optionally the answer shown after the hit. Labels: a short role for each person (`for`), then the steps in order (up to 6, e.g. "THEN", "REGRETTED", "WITHIN DAYS"), or a clock time as the last label (e.g. "5:01 PM") that the board races to',
  vote: '3 to 7 images: 2 to 4 contenders (logos or confirmed photos) lighting up in columns on their words, then 1 to 3 confirmed photos of the prize. With 4 columns the first 2 are knocked out, else the first 1; the survivors take the frame on the charged words. Labels: a column name for a contender (`for`, e.g. "MICROSOFT", "2017"), then stamps said after every column lit, one per knocked-out column (e.g. "REJECTED", "TWICE")',
  then_now: '2 to 5 images in this order: then (a place or event photo, or a logo), optionally its logo, the subject that was small (a photo), optionally the now photo and its logo shown on the charged words. Labels: a dateline said before the subject (e.g. "SEGA, 1996"), a short role for the subject (`for`), then between the cut and the hit a figure (e.g. "$5,000,000"), a line under it and a count line (e.g. "6 MONTHS TO LIVE"), and optionally a label said on the hit that replaces the charged words',
  table: '3 to 5 images: first a photo of the place, on its word; then the hub, a confirmed photo of the one person at the centre, on their word; then 1 to 3 others (confirmed photos or logos), each laid down on its word, pulled to the hub by cords on the charged words. Labels: a dateline and a title said before the hub (e.g. "FOUNDING DINNER"), then for any seat what they became (`for`, e.g. "SUED HIM")',
  fork: '2 to 6 images: person A on their name or role, person B on their name or role (confirmed photos), then optionally photos of the two roads (left the one not taken, right the one taken) and logos over them; the first road\'s word opens the fork and the charged words are the choice. Labels: a short role for A and B (`for`), then the left option and the right option (e.g. "RUN TSMC", "STAY AT NVIDIA")',
  // The scenes (2026-12-18; live since Lucas's yes the same day): each a real lit place with its own sound (kit/hooks/scenes/).
  fight_night: '2 sides, each a famous face or a logo; optionally the arena\'s centre picture on the hit',
  departures: 'words only (the board\'s rows), optionally 1 or 2 logos for the board\'s company column; a clock time as the last row',
  home_movie: '1 or 2 then pictures for the home movie, then 1 now picture for the cinema screen on the hit',
  coin_toss: 'the two roads, each a logo or a short label stamped on one face of the coin; optionally who flips it',
  boardroom: 'nameplates (a company or a role each), optionally a picture on the boardroom screen; the head chair on the hit',
  lock_screen: '1 to 4 notifications, each a known sender and words quoted exactly from the script; the last opens on the hit',
  server_hall: '1 to 3 pictures played across the racks\' glass doors; on the hit the racks go dark or red',
  trading_floor: '1 or 2 company names or logos for the board, and the real figure the board freezes on at the hit',
  courtroom: '1 to 3 exhibits (pictures) on the evidence screen, each on its words; the gavel on the hit',
  interrogation: '3 to 5 prints slapped on the table on their words; the lamp stops on the one that matters on the hit',
};

/** How many beats a hook takes. Wall of Screens takes many: it treats each image several ways. */
const BEATS: Record<HookId, { min: number; max: number }> = {
  flashbulb: { min: 3, max: 5 },
  wall_of_screens: { min: 5, max: 8 },
  lock_on: { min: 1, max: 4 },
  rewind: { min: 3, max: 5 },
  darkroom: { min: 1, max: 2 },
  slide_carousel: { min: 4, max: 7 },
  front_page: { min: 2, max: 4 },
  burn: { min: 2, max: 4 },
  crime_board: { min: 3, max: 6 },
  slot: { min: 3, max: 3 },
  decrypt: { min: 1, max: 1 },
  storm: { min: 4, max: 8 },
  versus: { min: 2, max: 3 },
  tower: { min: 5, max: 5 },
  redacted: { min: 2, max: 3 },
  deadline: { min: 2, max: 3 },
  vote: { min: 3, max: 7 },
  then_now: { min: 2, max: 5 },
  table: { min: 3, max: 5 },
  fork: { min: 2, max: 6 },
  // The scenes (2026-12-18; live since Lucas's yes the same day): each a real lit place with its own sound (kit/hooks/scenes/).
  fight_night: { min: 1, max: 6 },
  departures: { min: 1, max: 6 },
  home_movie: { min: 1, max: 6 },
  coin_toss: { min: 1, max: 6 },
  boardroom: { min: 1, max: 6 },
  lock_screen: { min: 1, max: 6 },
  server_hall: { min: 1, max: 6 },
  trading_floor: { min: 1, max: 6 },
  courtroom: { min: 1, max: 6 },
  interrogation: { min: 1, max: 6 },
};
const WALL_FALLBACK_MIN = 3;
/** The rebuilt Wall of Screens (2026-12-17) opens only through its own gate, never as the three-image fallback. */
const WALL_AS_FALLBACK = false;

/** The longest side a picture needs before it can hold the frame, and the shortest. Logos are drawn, so they only need the first. */
const MIN_LONG_SIDE = 900;
const MIN_SHORT_SIDE = 480;
/** Below this a photo looks soft at full frame. */
const SHARP_WIDTH = 1080;
/** A face taller than this share of the picture, or wider, is too close. */
const FACE_TOO_TALL = 0.5;
const FACE_TOO_WIDE = 0.8;
/** A target taller than this share of its photo leaves no room to zoom in. */
const TARGET_MAX_SHARE = 0.34;

const PHOTO_KINDS = new Set<string>(['person_photo', 'event_photo', 'place_photo', 'product', 'object']);
const PERSON_KINDS = new Set<string>(['person_photo', 'event_photo']);
const UNCONFIRMED = /\b(?:not confirmed|unconfirmed|not verified|unverified|cannot confirm|can't confirm|could not confirm|unclear whether)\b/i;
/** The look pass's wording for "only the caption names them" (harvest-look.md). */
const CAPTIONED = /\bcaptioned as\b/i;
/** A namesake: the caption names someone else who shares the name. Never the cast member, verified or not. */
const NAMESAKE = /\ba different person\b/i;

const hasFlag = (a: Asset, ...names: string[]) => (a.flags ?? []).some((f) => names.some((n) => f === n || f.startsWith(`${n}:`)));
const isLogo = (a: Asset) => a.kind === 'logo';
/** A picture all words and no face is a screen capture, whatever kind the look pass gave it: never a photo to a hook. */
const screenLike = (a: Asset) => hasFlag(a, 'text_heavy') && hasFlag(a, 'faces:0') && !(a.people ?? []).length;
const isPhoto = (a: Asset) => PHOTO_KINDS.has(a.kind) && !a.made && !a.character_image && !hasFlag(a, 'cutout') && !screenLike(a);
const named = (a: Asset) => (a.people ?? []).length > 0;
const hasWords = (a: Asset) => hasFlag(a, 'text_heavy') || ((a.regions as { words?: unknown[] } | undefined)?.words ?? []).length > 0;
const faceOf = (a: Asset) => a.face ?? a.regions?.faces?.[0] ?? null;

/**
 * Identity unconfirmed: such a picture never stands for a named person. The look pass sees pixels only, so it writes
 * "captioned as <name>" (older runs: "...; not confirmed") whenever no name shows in the picture; harvest's identity check
 * then confirms many of them from the page itself (`identity:verified`). A verified picture is confirmed, whatever its
 * `shows` says (Lucas, 2026-12-17: the Room 731 reel lost its Sutskever photos to that wording); a namesake never is. Pure.
 */
export function identityUnconfirmed(a: Pick<Asset, 'shows'> & { flags?: Asset['flags'] }): boolean {
  const shows = String(a.shows ?? '');
  if (NAMESAKE.test(shows)) return true;
  if ((a.flags ?? []).includes('identity:verified')) return false;
  return UNCONFIRMED.test(shows) || CAPTIONED.test(shows);
}

/** `shows` for a verified picture, without the look pass's "captioned as X; not confirmed." hedge. Pure. */
export function showsConfirmed(a: Pick<Asset, 'shows' | 'flags' | 'people'>): string {
  const shows = String(a.shows ?? '');
  if (identityUnconfirmed(a) || !(a.flags ?? []).includes('identity:verified')) return shows;
  return shows
    .replace(/\bcaptioned as ([^;.]+);\s*not confirmed\.?\s*/gi, (_, name: string) => `${name.trim()}. `)
    .replace(/\bcaptioned as\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A face too large for the picture to be shown as a photo of someone. Pure. */
export function faceTooClose(a: Pick<Asset, 'face'>): boolean {
  return Boolean(a.face && (a.face.h > FACE_TOO_TALL || a.face.w > FACE_TOO_WIDE));
}

function largeEnough(a: Asset): boolean {
  const long = Math.max(a.width ?? 0, a.height ?? 0);
  const short = Math.min(a.width ?? 0, a.height ?? 0);
  return isLogo(a) ? long >= MIN_SHORT_SIDE : long >= MIN_LONG_SIDE && short >= MIN_SHORT_SIDE;
}

/** The contract's usable image: large enough, identity not marked unconfirmed, face not too close. Pure. */
export function usableImage(a: Asset): boolean {
  return (isPhoto(a) || isLogo(a)) && largeEnough(a) && !identityUnconfirmed(a) && !faceTooClose(a) && !a.regions?.dup_of;
}

const sharp = (a: Asset) => {
  const px = a.regions?.sharp_width_px;
  return !Number.isFinite(px) || (px as number) >= SHARP_WIDTH;
};
const yearOf = (a: Asset): number | null => {
  if (a.date_confidence === 'unknown' || !a.date_taken) return null;
  const m = /\b(1[89]\d\d|20\d\d)\b/.exec(String(a.date_taken));
  return m ? Number(m[1]) : null;
};
const confirmedPerson = (a: Asset) => PERSON_KINDS.has(a.kind) && named(a) && hasFlag(a, 'identity:verified');
/** A confirmed photo of one person whose face code can place: what a name can be written under. */
const confirmedFace = (a: Asset) => isPhoto(a) && confirmedPerson(a) && (a.people ?? []).length === 1 && Boolean(faceOf(a));
/** Logos, including a photo that shows only one (harvest flags it). */
const logoLike = (a: Asset) => isLogo(a) || hasFlag(a, 'logo');
/** A photo of a place, never of a named person. */
const placePhoto = (a: Asset) => isPhoto(a) && a.kind === 'place_photo' && !named(a) && !hasFlag(a, 'logo');
/** Who or what a picture stands for: the same person twice is one side, one card. */
const identityOf = (a: Asset) => (logoLike(a) ? `logo:${a.regions?.phash ?? a.phash ?? a.id}` : `person:${(a.people ?? [])[0] ?? a.id}`);

/** A person's position in a photo wide enough to zoom into. */
function zoomTarget(a: Asset): boolean {
  if (!isPhoto(a)) return false;
  const f = faceOf(a);
  return Boolean(f && f.h <= TARGET_MAX_SHARE && f.h > 0);
}

/** Text that reads as a headline, cut of the site name a page title ends in; null when it isn't one. Always a verbatim part of the title. Pure. */
export function headlineOf(source: Pick<SourceRef, 'title' | 'publisher' | 'url'>): string | null {
  const title = String(source.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return null;
  if (/wikipedia/i.test(`${source.publisher ?? ''} ${source.url ?? ''} ${title}`)) return null;
  const cut = /^(.*\S)\s+[|–—-]\s+[^|–—-]{1,40}$/.exec(title)?.[1] ?? title;
  const words = cut.split(' ').length;
  return words >= 4 && words <= 18 ? cut : null;
}

/** One real headline per source, never repeating. Pure. */
export function realHeadlines(sources: readonly SourceRef[]): HookHeadline[] {
  const seen = new Set<string>();
  const out: HookHeadline[] = [];
  for (const s of sources ?? []) {
    const text = headlineOf(s);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push({ text, publisher: s.publisher, url: s.url });
  }
  return out;
}

/** Whether a headline's words appear exactly in a source's title. Pure. */
export function headlineIsVerbatim(h: Pick<HookHeadline, 'text'>, sources: readonly SourceRef[]): boolean {
  const text = String(h.text ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 0 && (sources ?? []).some((s) => String(s.title ?? '').replace(/\s+/g, ' ').includes(text));
}

/** The photos of the people who have enough of them for Flashbulb. */
function flashbulbAssets(usable: readonly Asset[]): string[] {
  const byPerson = new Map<string, string[]>();
  for (const a of usable) {
    if (!isPhoto(a) || !PERSON_KINDS.has(a.kind) || (a.people ?? []).length !== 1 || !faceOf(a) || !sharp(a)) continue;
    byPerson.set(a.people[0], [...(byPerson.get(a.people[0]) ?? []), a.id]);
  }
  return [...byPerson.values()].filter((ids) => ids.length >= BEATS.flashbulb.min).flat();
}

/** Photos with known dates, at most one per year, when they cover enough different years. */
function rewindAssets(usable: readonly Asset[]): string[] {
  const dated = usable.filter((a) => isPhoto(a) && yearOf(a) !== null);
  return new Set(dated.map(yearOf)).size >= BEATS.rewind.min ? dated.map((a) => a.id) : [];
}

const option = (id: HookId, assets: string[], headlines?: HookHeadline[]): HookOption => ({ id, meaning: MEANING[id], needs: NEEDS[id], assets, ...(headlines ? { headlines } : {}) });

/**
 * The cinematic five's gates (Lucas, 2026-12-17). Only confirmed identities stand for anyone; logos are drawn as they are.
 * Slot also needs a dollar figure in the opening words, since its counter shows that figure. Pure.
 */
function cinematicOptions(usable: readonly Asset[], words: string): HookOption[] {
  const out: HookOption[] = [];
  const faces = usable.filter(confirmedFace);
  const logos = usable.filter(logoLike);
  const places = usable.filter(placePhoto);
  const ids = (list: readonly Asset[]) => list.map((a) => a.id);
  const distinct = (list: readonly Asset[]) => new Set(list.map(identityOf)).size;
  if (faces.length >= BEATS.slot.min && moneyFigure(words)) out.push(option('slot', ids(faces)));
  const sharpFaces = faces.filter(sharp);
  if (sharpFaces.length) out.push(option('decrypt', ids(sharpFaces)));
  if (distinct(logos) >= 3 && places.length) out.push(option('storm', ids([...places, ...logos, ...faces])));
  const sides = [...faces, ...logos];
  if (distinct(sides) >= 2) out.push(option('versus', ids([...sides, ...usable.filter((a) => isPhoto(a) && !sides.includes(a) && !named(a))])));
  if (distinct(sides) >= BEATS.tower.min) out.push(option('tower', ids(sides)));
  out.push(...sixOptions(usable));
  return out;
}

/** A photo that may carry a name card: a confirmed person, or a photo naming no one. */
const safePhoto = (a: Asset) => confirmedFace(a) || (isPhoto(a) && !named(a) && !logoLike(a) && !hasWords(a));
/** A place or an event with no one named in it. */
const scenePhoto = (a: Asset) => isPhoto(a) && !named(a) && !logoLike(a) && (a.kind === 'place_photo' || a.kind === 'event_photo');

/**
 * The six's gates (2026-12-17, from their cards). Names print from the pictures, so only confirmed people and photos naming no
 * one stand in them; logos are drawn as they are. The director picks among them by meaning and fills their labels. Pure.
 */
function sixOptions(usable: readonly Asset[]): HookOption[] {
  const out: HookOption[] = [];
  const ids = (list: readonly Asset[]) => [...new Set(list.map((a) => a.id))];
  const faces = usable.filter(confirmedFace);
  const safe = usable.filter(safePhoto);
  const logos = usable.filter(logoLike);
  const scenes = usable.filter(scenePhoto);
  const sides = [...faces, ...logos];
  // Two different identities wherever two pictures stand for two people or sides.
  const distinct = (list: readonly Asset[]) => new Set(list.map(identityOf)).size;
  if (faces.length && distinct([...faces, ...safe, ...logos]) >= 2) out.push(option('redacted', ids([...faces, ...safe, ...logos])));
  if (distinct(safe) >= BEATS.deadline.min) out.push(option('deadline', ids(safe)));
  if (distinct(sides) >= BEATS.vote.min && faces.length >= 1) out.push(option('vote', ids(sides)));
  if (safe.length && distinct([...safe, ...logos]) >= BEATS.then_now.min) out.push(option('then_now', ids([...safe, ...logos])));
  if (scenes.length && faces.length && distinct([...faces, ...logos]) >= 2) out.push(option('table', ids([...scenes, ...faces, ...logos])));
  if (distinct(safe) >= 2) out.push(option('fork', ids([...safe, ...logos])));
  return out;
}

/**
 * The scenes' gates (2026-12-18). Only pictures that may stand for someone: confirmed people (a person the viewer would not
 * know shows by their role, never their name: `known: false`), photos naming no one, and logos. What a scene means is the
 * director's call (MEANING); the gate asks only for what its place needs to draw. Pure.
 */
function sceneOptions(usable: readonly Asset[], words: string): HookOption[] {
  const out: HookOption[] = [];
  const ids = (list: readonly Asset[]) => [...new Set(list.map((a) => a.id))];
  const faces = usable.filter(confirmedFace);
  const logos = usable.filter(logoLike);
  const standing = [...faces, ...usable.filter(safePhoto), ...logos];
  const distinct = (list: readonly Asset[]) => new Set(list.map(identityOf)).size;
  const any = distinct(standing) >= 1;
  // two sides in the ring
  if (distinct([...faces, ...logos]) >= 2) out.push(option('fight_night', ids([...faces, ...logos, ...standing])));
  // the board shows logos and words only
  if (logos.length) out.push(option('departures', ids(logos)));
  // a then and a now
  if (distinct(standing) >= 2) out.push(option('home_movie', ids(standing)));
  // two roads, one on each face of the coin
  if (distinct(standing) >= 2) out.push(option('coin_toss', ids(standing)));
  // nameplates: people or companies
  if (faces.length || logos.length) out.push(option('boardroom', ids([...faces, ...logos, ...standing])));
  if (any) out.push(option('lock_screen', ids(standing)));
  if (any) out.push(option('server_hall', ids(standing)));
  // its counter shows the opening words' own figure
  if (any && moneyFigure(words)) out.push(option('trading_floor', ids(standing)));
  if (any) out.push(option('courtroom', ids(standing)));
  if (any) out.push(option('interrogation', ids(standing)));
  return out;
}

/** Whether a hook's beats have the shape its template draws; the other hooks take any order. Pure. */
function shapeOk(id: HookId, beats: readonly HookBeat[], byId: ReadonlyMap<string, Asset>): boolean {
  const at = (i: number) => byId.get(beats[i]?.asset ?? '');
  const all = beats.map((b) => byId.get(b.asset)).filter((a): a is Asset => Boolean(a));
  if (all.length !== beats.length) return false;
  const side = (a: Asset | undefined) => Boolean(a && (confirmedFace(a) || logoLike(a)));
  if (id === 'slot') return beats.length === 3 && all.every(confirmedFace);
  if (id === 'decrypt') return beats.length === 1 && all.every(confirmedFace);
  if (id === 'storm') return all.some(placePhoto) && new Set(all.filter(logoLike).map(identityOf)).size >= 3 && all.every((a) => placePhoto(a) || logoLike(a) || confirmedFace(a));
  if (id === 'versus') return side(at(0)) && side(at(1)) && identityOf(at(0) as Asset) !== identityOf(at(1) as Asset) && (beats.length < 3 || !side(at(2)));
  if (id === 'tower') return beats.length === 5 && all.every(side) && new Set(all.map(identityOf)).size === 5;
  if (id === 'redacted') return confirmedFace(at(0) as Asset);
  if (id === 'deadline') return all.every(safePhoto);
  if (id === 'vote') return all.every(side) && confirmedFace(all[all.length - 1] as Asset);
  if (id === 'then_now') return all.some(safePhoto) && all.every((a) => safePhoto(a) || logoLike(a));
  if (id === 'table') return scenePhoto(at(0) as Asset) && confirmedFace(at(1) as Asset) && all.slice(2).every(side);
  if (id === 'fork') return safePhoto(at(0) as Asset) && safePhoto(at(1) as Asset) && all.every((a) => safePhoto(a) || logoLike(a));
  return true;
}

/** The hooks whose asset gate passes, each with the ids usable for it. Pure. */
/**
 * The hooks the director and problem solver may pick: every hook whose gate passes, except Front Page. Front Page is a backup only
 * (Lucas, 2026-11-07): behind Wall of Screens at three images and ahead of Darkroom in the fallback chain. Pure.
 */
export function hookOptions(inventory: VisualsInventory, sources: SourceRef[], words = ''): HookOption[] {
  return gatedOptions(inventory, sources, words).filter((o) => o.id !== 'front_page' && !RETIRED_HOOKS.has(o.id));
}

/**
 * Hooks Lucas killed (2026-12-17): never offered, never a fallback. Wall of Screens came back the same evening, rebuilt on its
 * original plates (kit/hooks/templates-plates.js). Their code stays so reels already made with them
 * still recompile and revise.
 */
export const RETIRED_HOOKS: ReadonlySet<HookId> = new Set<HookId>([
  'lock_on', 'rewind', 'front_page', 'burn', 'flashbulb', 'darkroom', 'crime_board',
  // Lucas, 2026-12-18: of the older sets only Projector Slides and Wall of Screens stay; the ten scenes replace the rest.
  'slot', 'decrypt', 'storm', 'versus', 'tower', 'redacted', 'deadline', 'vote', 'then_now', 'table', 'fork',
]);

/** Front Page's option when its gate passes, for the fallback chain only (none while it is retired). Pure. */
export function frontPageBackup(inventory: VisualsInventory, sources: SourceRef[]): HookOption | null {
  if (RETIRED_HOOKS.has('front_page')) return null;
  return gatedOptions(inventory, sources).find((o) => o.id === 'front_page') ?? null;
}

/** Every hook whose asset gate passes, in HOOK_IDS order. */
function gatedOptions(inventory: VisualsInventory, sources: SourceRef[], words = ''): HookOption[] {
  const assets = inventory?.assets ?? [];
  const usable = assets.filter(usableImage);
  const photos = usable.filter(isPhoto);
  const out: HookOption[] = [];

  const flash = flashbulbAssets(usable);
  if (flash.length) out.push(option('flashbulb', flash));

  if (usable.length >= BEATS.wall_of_screens.min) out.push(option('wall_of_screens', usable.map((a) => a.id)));

  const targets = photos.filter(zoomTarget).map((a) => a.id);
  if (targets.length >= BEATS.lock_on.min) out.push(option('lock_on', [...targets, ...usable.filter(isLogo).map((a) => a.id)]));

  const dated = rewindAssets(usable);
  if (dated.length) out.push(option('rewind', dated));

  // Darkroom develops a person (Lucas, 2026-11-08): only confirmed photos of people are its prints.
  const people = photos.filter(confirmedPerson);
  if (people.length) out.push(option('darkroom', people.map((a) => a.id)));

  const varied = new Set(usable.map((a) => a.regions?.phash ?? a.phash ?? a.id));
  if (varied.size >= BEATS.slide_carousel.min) out.push(option('slide_carousel', usable.map((a) => a.id)));

  const headlines = realHeadlines(sources ?? []);
  if (headlines.length && usable.length >= BEATS.front_page.min) out.push(option('front_page', usable.map((a) => a.id), headlines));

  const clean = photos.filter((a) => !hasWords(a) && sharp(a));
  if (clean.length >= BEATS.burn.min) out.push(option('burn', clean.map((a) => a.id)));

  if (varied.size >= BEATS.crime_board.min) out.push(option('crime_board', usable.map((a) => a.id)));

  out.push(...cinematicOptions(usable, words));
  out.push(...sceneOptions(usable, words));

  return HOOK_IDS.flatMap((id) => out.filter((o) => o.id === id));
}

// ── The resolve ─────────────────────────────────────────────────────────────────────────────────

/** `script`: every line of the script, for labels quoted from beyond the opening line; `roles`: the cast's roles, for a caption's role. */
type ResolveContext = { inventory: VisualsInventory; sources: SourceRef[]; words: string; script?: string; roles?: readonly string[] };

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const key = (v: unknown) => clean(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The spoken words of the line, one per place. */
const spoken = (words: string) => clean(words).split(' ').filter(Boolean);

/** Whether the line says these words in a row. Pure. */
function says(words: string, phrase: string): boolean {
  const want = key(phrase);
  return want.length > 0 && ` ${key(words)} `.includes(` ${want} `);
}

/** Where the phrase starts in the line, in spoken words; -1 when the line doesn't say it. Pure. */
export function chargedStart(words: string, phrase: string): number {
  const all = spoken(words);
  const want = key(phrase);
  if (!want) return -1;
  return all.findIndex((_, i) => ` ${key(all.slice(i).join(' '))} `.startsWith(` ${want} `));
}

/** The words a hit lands on when no one named them: the line's payoff. Always words the line says. Pure. */
export function chargedWords(words: string): string {
  const all = spoken(words);
  if (!all.length) return '';
  // The hit lands on the line's payoff, however late (Lucas, 2026-12-17; the 2.5 s rule of 2026-11-08 is gone): the
  // hook builds to it. Code's own pick: the line's last figure, else the last word of its last clause.
  const figures = all.map((w, i) => (/\d/.test(w) ? i : -1)).filter((i) => i >= 0);
  const figure = figures[figures.length - 1];
  if (figure !== undefined) return oneChargedWord(all.slice(figure, figure + 2).join(' '));
  const comma = all.slice(0, -1).reduce((at, w, i) => (/[,;:]$/.test(w) && i >= 2 ? i : at), -1);
  return oneChargedWord(all.slice(comma >= 0 ? comma + 1 : Math.floor(all.length / 2)).join(' '));
}

/** The names a picture stands for: the people in it, or the company its logo is. */
function namesOf(a: Asset | undefined): string[] {
  if (!a) return [];
  const company = a.kind === 'logo' ? (a.flags ?? []).filter((f) => f.startsWith('want:company:')).map((f) => f.slice('want:company:'.length).replace(/-/g, ' ')) : [];
  return [...(a.people ?? []), ...company].filter(Boolean);
}

/** The words of the line that name the picture: a full name, else its surname; null when the line names it nowhere. */
function nameSaid(words: string, a: Asset | undefined): string | null {
  for (const n of namesOf(a)) {
    const parts = key(n).split(' ');
    const last = parts[parts.length - 1] ?? '';
    const said = says(words, n) ? key(n) : parts.length > 1 && last.length > 2 && says(words, last) ? last : '';
    // As the line writes it, so the beat's words match the voice exactly.
    if (said) return spoken(words).slice(chargedStart(words, said), chargedStart(words, said) + said.split(' ').length).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  }
  return null;
}

/**
 * A picture of a named person or company lands on its name where the line says it (Lucas, 2026-12-17: the Google logo
 * came up on "co-founded OpenAI"). Only the first picture of each name moves (a hook of one person keeps its other
 * beats). Null when the names would put the pictures out of spoken order: then this hook doesn't fit the line. Pure.
 */
export function anchorNames(beats: readonly HookBeat[], byId: ReadonlyMap<string, Asset>, words: string, flags: string[]): HookBeat[] | null {
  const named = new Set<string>();
  const moved: string[] = [];
  const out = beats.map((b) => {
    const name = nameSaid(words, byId.get(b.asset));
    if (!name || named.has(key(name))) return b;
    named.add(key(name));
    const on = key(b.on);
    if (on && says(words, b.on) && key(name).split(' ').some((w) => ` ${on} `.includes(` ${w} `))) return b;
    moved.push(`${b.asset} lands on its name "${name}"${b.on ? `, not "${b.on}"` : ''}.`);
    return { asset: b.asset, on: name };
  });
  let last = -1;
  for (const b of out) {
    const at = b.on ? chargedStart(words, b.on) : -1;
    if (at < 0) continue;
    if (at < last) return null;
    last = at;
  }
  flags.push(...moved);
  return out;
}

/** The charged word is one short concrete word (Lucas, 2026-12-17): at most this many letters where the line allows. */
export const CHARGED_MAX_LETTERS = 10;
/** A figure's unit rides with it: "$44 million" is one beat. */
const MAGNITUDE = /^(?:hundred|thousand|million|billion|trillion|percent|%)$/i;
const FUNCTION_WORDS = new Set(
  'a an the and or but so of to in on at by for from with as is was were be been are it its it\'s he she they them his her their this that these those then than who whom which what when where why how not no just only also very all into onto over under up out off'.split(' '),
);
const bare = (w: string) => w.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, '');

/**
 * One charged word from a phrase: a figure (with its unit), else its last content word of at most CHARGED_MAX_LETTERS
 * letters (a phrase's stress falls on its end), else its last content word. Always words the phrase says. Pure.
 */
export function oneChargedWord(phrase: string): string {
  const all = spoken(phrase).map(bare).filter(Boolean);
  if (all.length <= 1) return all[0] ?? '';
  const figure = all.findIndex((w) => /\d/.test(w));
  if (figure >= 0) return MAGNITUDE.test(all[figure + 1] ?? '') ? `${all[figure]} ${all[figure + 1]}` : all[figure]!;
  const content = all.filter((w) => !FUNCTION_WORDS.has(w.toLowerCase()));
  const short = content.filter((w) => w.length <= CHARGED_MAX_LETTERS);
  return short[short.length - 1] ?? content[content.length - 1] ?? all[all.length - 1]!;
}

/** Beats on evenly spread words of the line: code's own timing when no one chose. */
function spreadBeats(assets: readonly string[], words: string, { until = 1 }: { until?: number } = {}): HookBeat[] {
  const all = spoken(words);
  return assets.map((asset, i) => {
    const at = Math.floor((i / Math.max(1, assets.length)) * all.length * until);
    // Two words, so a common word lands where it was meant to and not on its first use.
    return { asset, on: all.slice(at, at + 2).join(' ').replace(/[,.;:!?]+$/, '') };
  });
}

/** Faces first, then the sharpest, so code's own choice opens on a person where it can. */
function ranked(ids: readonly string[], byId: ReadonlyMap<string, Asset>, words: string): string[] {
  const line = key(words);
  const score = (a: Asset | undefined) => {
    if (!a) return -1;
    const inLine = (a.people ?? []).some((p) => key(p).split(' ').some((w) => w.length > 2 && ` ${line} `.includes(` ${w} `)));
    return (inLine ? 4 : 0) + (faceOf(a) ? 2 : 0) + (isPhoto(a) ? 1 : 0) + (sharp(a) ? 0.5 : 0) - (hasWords(a) ? 2 : 0);
  };
  return [...ids].sort((x, y) => score(byId.get(y)) - score(byId.get(x)));
}

/** Pictures that aren't the same picture twice, ordered to alternate between people and kinds. */
function varied(ids: readonly string[], byId: ReadonlyMap<string, Asset>, count: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const of = (id: string) => (byId.get(id)?.people ?? [])[0] ?? byId.get(id)?.kind ?? id;
  for (const id of ids) {
    if (out.length >= count) break;
    if (!seen.has(of(id))) {
      out.push(id);
      seen.add(of(id));
    }
  }
  for (const id of ids) {
    if (out.length >= count) break;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** One person's photos for Flashbulb: the person the most beats already show, or the first with enough. */
function flashbulbPerson(ids: readonly string[], byId: ReadonlyMap<string, Asset>, picked: readonly string[] = []): string[] {
  const of = (id: string) => byId.get(id)?.people?.[0] ?? '';
  const counts = new Map<string, number>();
  for (const id of picked) counts.set(of(id), (counts.get(of(id)) ?? 0) + 1);
  const pool = [...new Set(ids.map(of))].filter((p) => ids.filter((id) => of(id) === p).length >= BEATS.flashbulb.min);
  const person = [...pool].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0];
  return ids.filter((id) => of(id) === person);
}

/** One photo per year, newest first, ending on the earliest. */
function rewindRun(ids: readonly string[], byId: ReadonlyMap<string, Asset>, count: number): string[] {
  const year = (id: string) => yearOf(byId.get(id) as Asset) ?? 0;
  const one = new Map<number, string>();
  for (const id of ids) if (!one.has(year(id))) one.set(year(id), id);
  const years = [...one.keys()].sort((a, b) => b - a);
  const keep = years.length <= count ? years : [...years.slice(0, count - 1), years[years.length - 1]];
  return keep.map((y) => one.get(y) as string);
}

/** Code's own beats for a hook, from what its option offers. Pure. */
function codeBeats(o: HookOption, byId: ReadonlyMap<string, Asset>, words: string): HookBeat[] {
  const top = ranked(o.assets, byId, words);
  if (o.id === 'flashbulb') return spreadBeats(flashbulbPerson(top, byId).slice(0, BEATS.flashbulb.max), words, { until: 0.6 });
  if (o.id === 'rewind') return spreadBeats(rewindRun(o.assets, byId, 4), words, { until: 0.6 });
  if (o.id === 'lock_on') return spreadBeats(varied(top, byId, 3), words);
  if (o.id === 'darkroom') return spreadBeats([top.find((id) => { const a = byId.get(id); return a ? confirmedPerson(a) : false; }) ?? top[0]].filter((id): id is string => Boolean(id)), words);
  if (o.id === 'wall_of_screens') return spreadBeats(varied(top, byId, BEATS.wall_of_screens.min), words);
  // The projector's slides all clack before its hit (the charged words): code spreads them over the words before them.
  if (o.id === 'slide_carousel') {
    const all = spoken(words).length || 1;
    const before = chargedStart(words, chargedWords(words));
    return spreadBeats(varied(top, byId, 4), words, { until: Math.max(0.25, Math.min(1, (before - 1) / all)) });
  }
  const pool = (test: (a: Asset) => boolean) => top.filter((id) => { const a = byId.get(id); return Boolean(a && test(a)); });
  const byIdentity = (ids: readonly string[], count: number) => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) if (out.length < count && !seen.has(identityOf(byId.get(id) as Asset))) { out.push(id); seen.add(identityOf(byId.get(id) as Asset)); }
    return out;
  };
  if (o.id === 'slot') return spreadBeats(varied(pool(confirmedFace), byId, 3), words, { until: 0.6 });
  if (o.id === 'decrypt') return spreadBeats(pool(confirmedFace).slice(0, 1), words);
  if (o.id === 'storm') {
    const person = pool(confirmedFace).filter((id) => (byId.get(id)?.people ?? []).some((p) => says(words, p.split(' ').pop() ?? '')));
    return spreadBeats([...pool(placePhoto).slice(0, 1), ...byIdentity(pool(logoLike), 4), ...person.slice(0, 1)], words, { until: 0.6 });
  }
  if (o.id === 'versus') {
    const sides = byIdentity(pool((a) => confirmedFace(a) || logoLike(a)), 2);
    const room = top.find((id) => { const a = byId.get(id); return Boolean(a && isPhoto(a) && !named(a) && !logoLike(a)); });
    return spreadBeats([...sides, ...(room ? [room] : [])], words, { until: 0.7 });
  }
  if (o.id === 'tower') {
    // Logos at the bottom, people above (the lab's order), five different identities.
    const cards = byIdentity([...pool(logoLike).slice(0, 8), ...pool(confirmedFace)], 8);
    const logos = cards.filter((id) => logoLike(byId.get(id) as Asset)).slice(0, 2);
    const rest = cards.filter((id) => !logos.includes(id));
    const people = rest.filter((id) => !logoLike(byId.get(id) as Asset));
    const picked = [...logos, ...people, ...rest.filter((id) => !people.includes(id))].slice(0, BEATS.tower.max);
    return spreadBeats(picked, words, { until: 0.6 });
  }
  // The six, laid out as their shapes read them (cards: build notes 2026-12-17); labels are the director's alone.
  if (o.id === 'redacted') return spreadBeats(byIdentity([...pool(confirmedFace), ...pool((a) => safePhoto(a) || logoLike(a))], 2), words, { until: 0.6 });
  if (o.id === 'deadline' || o.id === 'fork') return spreadBeats(byIdentity(pool(safePhoto), 2), words, { until: 0.6 });
  if (o.id === 'vote') {
    const cols = byIdentity(pool(logoLike).length >= 2 ? pool(logoLike) : pool((a) => confirmedFace(a) || logoLike(a)), 3);
    const prize = pool(confirmedFace).find((id) => !cols.includes(id));
    return spreadBeats([...cols.slice(0, prize ? 3 : 2), ...(prize ? [prize] : cols.slice(2, 3))], words, { until: 0.6 });
  }
  if (o.id === 'then_now') {
    const then = pool(scenePhoto)[0] ?? pool(logoLike)[0];
    const subject = pool(safePhoto).find((id) => id !== then);
    return spreadBeats([then, subject].filter((id): id is string => Boolean(id)), words, { until: 0.6 });
  }
  if (o.id === 'table') {
    const hub = pool(confirmedFace)[0];
    return spreadBeats([pool(scenePhoto)[0], hub, ...byIdentity(pool((a) => confirmedFace(a) || logoLike(a)).filter((id) => id !== hub), 3)].filter((id): id is string => Boolean(id)), words, { until: 0.6 });
  }
  // The scenes: up to four different people or companies, all landing before the build into the hit.
  if (SCENE_IDS.has(o.id)) return spreadBeats(byIdentity(top, 4), words, { until: 0.7 });
  return spreadBeats(varied(top, byId, Math.min(BEATS[o.id].max, Math.max(BEATS[o.id].min, 4))), words);
}
const SCENE_IDS: ReadonlySet<HookId> = new Set<HookId>(['fight_night', 'departures', 'home_movie', 'coin_toss', 'boardroom', 'lock_screen', 'server_hall', 'trading_floor', 'courtroom', 'interrogation']);

/** Code's own choice of one qualifying hook: its pictures, spread over the line, and the words its hit lands on. Pure. */
export function codeHook(o: HookOption, ctx: { inventory: VisualsInventory; words: string }): HookChoice {
  const byId = new Map((ctx.inventory?.assets ?? []).map((a) => [a.id, a]));
  return { id: o.id, beats: codeBeats(o, byId, ctx.words), charged: chargedWords(ctx.words), ...(o.headlines ? { headlines: o.headlines } : {}) };
}

/** Code's pick when no one chose: the scenes (the strictest gates first, so what a reel uniquely holds opens it), then the plates pair. The options are already balanced (balancedOptions), so this order never lets one hook dominate. */
const CODE_ORDER: HookId[] = (['trading_floor', 'fight_night', 'departures', 'coin_toss', 'home_movie', 'boardroom', 'courtroom', 'interrogation', 'lock_screen', 'server_hall', 'slot', 'storm', 'tower', 'versus', 'decrypt', 'table', 'vote', 'fork', 'then_now', 'deadline', 'redacted', 'crime_board', 'flashbulb', 'wall_of_screens', 'lock_on', 'rewind', 'slide_carousel', 'burn'] as HookId[]).filter((id) => !RETIRED_HOOKS.has(id));

// ── Rest between uses ───────────────────────────────────────────────────────────────────────────

/**
 * How many of the latest reels a hook sits out after it runs (Lucas, 2026-12-10: Burn and the projector opened almost every
 * reel). A hard rule, not a quota: a resting hook is simply not offered; meaning still picks among the rest. Burn rests longest.
 */
export const HOOK_REST: Record<HookId, number> = {
  flashbulb: 2,
  wall_of_screens: 2,
  lock_on: 2,
  rewind: 2,
  darkroom: 2,
  slide_carousel: 3,
  front_page: 2,
  burn: 6,
  crime_board: 2,
  slot: 2,
  decrypt: 3,
  storm: 2,
  versus: 2,
  tower: 2,
  redacted: 3,
  deadline: 3,
  vote: 3,
  then_now: 3,
  table: 3,
  fork: 3,
  // The scenes (2026-12-18; live since Lucas's yes the same day): each a real lit place with its own sound (kit/hooks/scenes/).
  fight_night: 2,
  departures: 2,
  home_movie: 2,
  coin_toss: 2,
  boardroom: 2,
  lock_screen: 2,
  server_hall: 2,
  trading_floor: 2,
  courtroom: 2,
  interrogation: 2,
};

/**
 * The options minus every hook still resting. `recent`: the hooks of the latest reels, newest first. When every option is
 * resting, the one used longest ago stays, so a reel is never left without a hook. Pure.
 */
export function restedOptions(options: readonly HookOption[], recent: readonly (string | null | undefined)[]): HookOption[] {
  const age = (id: HookId) => {
    const i = recent.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const fresh = options.filter((o) => age(o.id) >= HOOK_REST[o.id]);
  if (fresh.length || !options.length) return fresh;
  return [[...options].sort((a, b) => age(b.id) - age(a.id))[0]];
}

/**
 * Even rotation (Lucas, 2026-12-18: "all the hooks will be rotated through evenly. I don't want any one hook to dominate").
 * Over the latest BALANCE_WINDOW reels, a hook is offered only while it has been used no more than BALANCE_SLACK times
 * more than the least-used hook this reel could take. The director still picks by meaning among what is offered, so the
 * slack leaves it a real choice; the gap between the most- and least-used of any reel's options can never pass
 * BALANCE_SLACK + 1. A hook that suits few stories is never held back by the ones that suit every story: it is compared
 * only against hooks that qualify for the same reel. Applied after the rest rule. Pure.
 */
export const BALANCE_WINDOW = 40;
export const BALANCE_SLACK = 1;
export function balancedOptions(options: readonly HookOption[], recent: readonly (string | null | undefined)[]): HookOption[] {
  const rested = restedOptions(options, recent);
  if (rested.length <= 1) return rested;
  const window = recent.slice(0, BALANCE_WINDOW);
  const uses = (id: HookId) => window.filter((h) => h === id).length;
  const least = Math.min(...rested.map((o) => uses(o.id)));
  return rested.filter((o) => uses(o.id) <= least + BALANCE_SLACK);
}

/** The chain when nothing qualifies: Wall of Screens at three images, then Front Page, then Darkroom (all three retired), then one confirmed photo of a person (Decrypt, retired; now Interrogation), then the blueprint's frame. */
function fallbackChoice(options: readonly HookOption[], usable: readonly Asset[], byId: ReadonlyMap<string, Asset>, ctx: ResolveContext, flags: string[]): HookChoice | null {
  const words = ctx.words;
  const charged = chargedWords(words);
  if (WALL_AS_FALLBACK && !RETIRED_HOOKS.has('wall_of_screens') && usable.length >= WALL_FALLBACK_MIN) {
    const assets = varied(ranked(usable.map((a) => a.id), byId, words), byId, WALL_FALLBACK_MIN);
    return { id: 'wall_of_screens', beats: spreadBeats(assets, words), charged, fallback: 'wall_of_screens_3', flags: [...flags, 'No hook qualified: Wall of Screens opens on three images, below its usual five.'] };
  }
  const page = frontPageBackup(ctx.inventory, ctx.sources ?? []);
  if (page) return { ...codeHook(page, ctx), fallback: 'front_page', flags: [...flags, 'No hook qualified: Front Page opens on real headlines, as the backup.'] };
  const dark = RETIRED_HOOKS.has('darkroom') ? undefined : options.find((o) => o.id === 'darkroom');
  if (dark) return { id: 'darkroom', beats: codeBeats(dark, byId, words), charged, fallback: 'darkroom', flags: [...flags, 'No hook qualified: Darkroom opens on one confirmed photo as a bordered print.'] };
  // Any confirmed photo of a person, sharp or not, face placed or not: Decrypt resolved it from blocks; since Decrypt's
  // retirement (2026-12-18) it lands as one print on the Interrogation table (the fit lays a soft photo on its own blur).
  const person = ranked(usable.filter((a) => isPhoto(a) && confirmedPerson(a)).map((a) => a.id), byId, words)[0];
  if (person && !RETIRED_HOOKS.has('decrypt')) return { id: 'decrypt', beats: spreadBeats([person], words), charged, fallback: 'decrypt', flags: [...flags, 'No hook qualified: Decrypt resolves one confirmed photo of a person.'] };
  if (person && !RETIRED_HOOKS.has('interrogation')) return { id: 'interrogation', beats: spreadBeats([person], words), charged, fallback: 'interrogation', flags: [...flags, 'No hook qualified: Interrogation lays one confirmed photo of a person on its table.'] };
  flags.push('No hook qualified and no confirmed photo exists: frame 1 renders from its blueprint.');
  return null;
}

/** The code's choice among what qualifies. Pure. */
function codeChoice(options: readonly HookOption[], ctx: ResolveContext, byId: ReadonlyMap<string, Asset>, flags: string[]): HookChoice | null {
  const usable = (ctx.inventory?.assets ?? []).filter(usableImage);
  // Code's pick: the first hook in its order whose pictures can land on their names in the order its scene draws.
  const laid = new Map<string, HookBeat[]>();
  const pick = CODE_ORDER.map((id) => options.find((o) => o.id === id)).find((o) => {
    const b = o ? anchorNames(codeBeats(o, byId, ctx.words), byId, ctx.words, flags) : null;
    if (o && b) laid.set(o.id, b);
    return Boolean(b);
  });
  if (!pick) return fallbackChoice(options, usable, byId, ctx, flags);
  return {
    id: pick.id,
    beats: laid.get(pick.id)!,
    charged: chargedWords(ctx.words),
    ...(pick.headlines ? { headlines: pick.headlines } : {}),
    flags,
  };
}

/**
 * The hook that runs: a valid choice as it is; assets outside the option dropped, and beats topped up from the option when
 * that leaves too few; an ineligible or missing choice replaced by code's. Flags say what changed. Pure.
 */
export function resolveHook(proposed: HookChoice | null | undefined, options: HookOption[], ctx: ResolveContext): HookChoice | null {
  const byId = new Map((ctx.inventory?.assets ?? []).map((a) => [a.id, a]));
  const flags: string[] = [...(proposed?.flags ?? [])];
  if (!proposed) {
    flags.push('The director named no hook: code chose one.');
    return withFlags(codeChoice(options, ctx, byId, flags));
  }
  // A plan already resolved to the Front Page backup keeps it; nothing else may pick it.
  const o = options.find((x) => x.id === proposed.id) ?? (proposed.id === 'front_page' && proposed.fallback === 'front_page' ? frontPageBackup(ctx.inventory, ctx.sources ?? []) ?? undefined : undefined);
  if (!o) {
    flags.push(`The chosen hook ${proposed.id} doesn't have the assets it needs: code chose another.`);
    return withFlags(codeChoice(options, ctx, byId, flags));
  }

  const limit = BEATS[o.id];
  const allowed = new Set(o.assets);
  const kept: HookBeat[] = [];
  for (const b of proposed.beats ?? []) {
    if (!allowed.has(b?.asset)) flags.push(`${b?.asset} doesn't qualify for ${o.id}: dropped.`);
    else if (kept.some((k) => k.asset === b.asset)) flags.push(`${b.asset} was used twice in ${o.id}: dropped.`);
    else kept.push({ asset: b.asset, on: clean(b.on) });
  }
  let beats = kept;
  if (o.id === 'flashbulb') {
    const person = new Set(flashbulbPerson(o.assets, byId, kept.map((b) => b.asset)));
    const others = beats.filter((b) => !person.has(b.asset));
    if (others.length) flags.push(`Flashbulb shows one person: ${others.map((b) => b.asset).join(', ')} dropped.`);
    beats = beats.filter((b) => person.has(b.asset));
  }
  if (o.id === 'rewind') {
    const years = new Set<number>();
    beats = beats.filter((b) => {
      const y = yearOf(byId.get(b.asset) as Asset);
      if (y === null || years.has(y)) {
        flags.push(`${b.asset} repeats a year on the tape: dropped.`);
        return false;
      }
      years.add(y);
      return true;
    });
  }
  if (beats.length > limit.max) {
    flags.push(`${o.id} takes at most ${limit.max} images: the rest dropped.`);
    beats = beats.slice(0, limit.max);
  }
  if (beats.length < limit.min) {
    const pool = o.id === 'flashbulb' ? flashbulbPerson(o.assets, byId, beats.map((b) => b.asset)) : o.id === 'rewind' ? rewindRun(o.assets, byId, limit.min + 1) : ranked(o.assets, byId, ctx.words);
    const years = new Set(beats.map((b) => yearOf(byId.get(b.asset) as Asset)));
    const extra = pool.filter((id) => !beats.some((b) => b.asset === id) && (o.id !== 'rewind' || !years.has(yearOf(byId.get(id) as Asset))));
    const added = extra.slice(0, limit.min - beats.length);
    if (added.length) flags.push(`${o.id} needed ${limit.min} images: code added ${added.join(', ')}.`);
    beats = [...beats, ...added.map((asset) => ({ asset, on: '' }))];
  }
  if (beats.length >= limit.min && !shapeOk(o.id, beats, byId)) {
    const own = codeBeats(o, byId, ctx.words);
    flags.push(`${o.id}'s pictures weren't in the order its scene draws: code laid them out.`);
    beats = own;
  }
  if (beats.length < limit.min || !shapeOk(o.id, beats, byId)) {
    flags.push(`${o.id} could not get ${limit.min} images: code chose another.`);
    return withFlags(codeChoice(options.filter((x) => x.id !== o.id), ctx, byId, flags));
  }

  const onNames = anchorNames(beats, byId, ctx.words, flags);
  if (!onNames) {
    flags.push(`${o.id}'s pictures can't land on their names in the order its scene draws: code chose another.`);
    return withFlags(codeChoice(options.filter((x) => x.id !== o.id), ctx, byId, flags));
  }
  beats = withKnown(onNames, proposed.beats, byId, flags);

  const charged = clean(proposed.charged);
  let useCharged = says(ctx.words, charged) ? charged : chargedWords(ctx.words);
  if (useCharged !== charged) flags.push(`The charged words "${charged}" aren't in the line: the hit lands on "${useCharged}".`);

  const single = oneChargedWord(useCharged);
  if (single && single !== useCharged) {
    flags.push(`The charged words "${useCharged}" are more than one word: the hit lands on "${single}".`);
    useCharged = single;
  }
  const choice: HookChoice = { id: o.id, beats, charged: useCharged };
  if (o.id === 'front_page') {
    const verbatim = (proposed.headlines ?? []).filter((h) => {
      const ok = headlineIsVerbatim(h, ctx.sources ?? []);
      if (!ok) flags.push(`The headline "${clean(h?.text).slice(0, 60)}" isn't in any source: dropped.`);
      return ok;
    });
    choice.headlines = verbatim.length ? verbatim : o.headlines;
  }
  const labels = checkedLabels(proposed.labels, beats, ctx, flags);
  if (labels.length) choice.labels = labels;
  if (proposed.fallback) choice.fallback = proposed.fallback;
  return withFlags({ ...choice, flags });
}

/**
 * The director's `known` marks (Lucas, 2026-12-18), carried by picture onto the beats code kept or laid out. A beat it didn't
 * mark keeps no flag, and prints its name as before. An opening on the face of someone the viewer wouldn't know is flagged:
 * the rule is the director's to keep. Pure.
 */
export function withKnown(beats: readonly HookBeat[], proposed: readonly Partial<HookBeat>[] | undefined, byId: ReadonlyMap<string, Asset>, flags: string[]): HookBeat[] {
  const marks = new Map((proposed ?? []).filter((b) => typeof b?.known === 'boolean').map((b) => [b.asset, b.known as boolean]));
  const out = beats.map((b) => (marks.has(b.asset) ? { ...b, known: marks.get(b.asset) } : b));
  const first = out[0] ? byId.get(out[0].asset) : undefined;
  if (out[0]?.known === false && first && named(first) && !logoLike(first)) flags.push(`The hook opens on ${out[0].asset}, a face the viewer wouldn't know.`);
  return out;
}

/** A label's limits: words, letters (spaces and marks not counted) and how many a hook may print. */
export const HOOK_LABEL_WORDS = 3;
export const HOOK_LABEL_LETTERS = 18;
export const HOOK_LABELS_MAX = 8;

/**
 * The labels a hook may print: each short, quoted from the opening line or the script (a caption's role may also come from
 * the cast's roles), a caption only for a picture in the hook. Anything else is dropped with a flag: code never invents a
 * word on screen, and a hook draws without labels. Pure.
 */
export function checkedLabels(raw: unknown, beats: readonly HookBeat[], ctx: Pick<ResolveContext, 'words' | 'script' | 'roles'>, flags: string[]): HookLabel[] {
  const out: HookLabel[] = [];
  const pictures = new Set(beats.map((b) => b.asset));
  const sources = [ctx.words, ctx.script ?? ''];
  for (const l of Array.isArray(raw) ? (raw as Partial<HookLabel>[]) : []) {
    const text = clean(l?.text);
    if (!text) continue;
    const forAsset = clean(l?.for) || null;
    const letters = text.replace(/[^\p{L}\p{N}]/gu, '').length;
    if (spoken(text).length > HOOK_LABEL_WORDS || letters > HOOK_LABEL_LETTERS) flags.push(`The label "${text.slice(0, 40)}" is too long for the screen: dropped.`);
    else if (forAsset && !pictures.has(forAsset)) flags.push(`The label "${text}" captions ${forAsset}, which isn't in the hook: dropped.`);
    else if (!sources.some((s) => says(s, text)) && !(forAsset && (ctx.roles ?? []).some((r) => says(r, text)))) flags.push(`The label "${text}" isn't in the script: dropped.`);
    else if (out.length >= HOOK_LABELS_MAX) flags.push(`A hook prints at most ${HOOK_LABELS_MAX} labels: "${text}" dropped.`);
    else out.push({ text, on: clean(l?.on), ...(forAsset ? { for: forAsset } : {}) });
  }
  return out;
}

function withFlags(choice: HookChoice | null): HookChoice | null {
  if (!choice) return null;
  const { flags, ...rest } = choice;
  return flags?.length ? { ...rest, flags: [...new Set(flags)] } : rest;
}
