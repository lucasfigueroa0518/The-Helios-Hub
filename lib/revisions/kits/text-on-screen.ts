/**
 * Revisions that do anything: the text on screen kit (the `reels` vertical; "text on screen" to people).
 * Contract: planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md §4; leaves: coverage.ts TYPE_LEAVES.reels.
 *
 * The recipe (kits/text-on-screen/recipe.ts) is every stored part of one reel: the words and their cue,
 * the text plate, the opening hook (effect, timing, sound), the grade, the scene and motion prompts, the
 * caption and hashtags, the Instagram song and its two volumes, and the cover (G7).
 *
 *   set / arrange / time   never call a model. Free fields (caption, hashtags, song, volumes, cover) are
 *                          written at once. Fields the video shows (words, cue, hook, grade, prompts) go in
 *                          the draft; `set` on a prompt or the grade marks a new still or clip as needed and
 *                          render makes it (their estimate says so).
 *   write                  the reel's copy writer with the brief as its own note.
 *   find                   a background the person supplied (link or upload, G1), then a new clip from it.
 *   generate               scene writer → image model → new clip (kind image), or motion writer → video model (clip).
 *   score                  the Instagram song (choice and two volumes only: it always plays from its start) and the hook sound.
 *   design                 a custom text plate (G6): text engine settings for how the words sit on the clip.
 *   edit_html              the text plate as HTML (html, or a brief to the designer): drawn by the browser over the
 *                          clean clip in place of the text engine; the plate (and the words it draws) is hand-edited.
 *   render                 makes what `set` left, re-lays the words, hook and sound over the clean clip (G3) and
 *                          commits the draft in one guarded write. Every file it writes has a new name.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import type { HookTiming } from '@/lib/reels/visual/hook';
import { motionRecord } from '@/lib/reels/visual/motion-prompt';

import { createTextOnScreenDescription } from '../descriptions/text-on-screen';
import type { ArgsOf, KitCtx, RevisionKit, SetAside, Target, ToolImpl, ToolResult, Touched } from '../kit';
import {
  bad,
  changeOf,
  clone,
  commit,
  createKit,
  DESIGN_ESTIMATE_USD,
  failed,
  findField,
  guardOf,
  isResult,
  metered,
  normPath,
  notFor,
  notFound,
  same,
  sharedTools,
  staleNote,
  validate,
  working,
  type Change,
  type FieldDef,
  type Patch,
  type TypeAdapter,
  withHtml,
} from '../toolbox';

import { factCheckReel, shownWords, typeChecksReel } from './text-on-screen/checks';
import { plateHtmlStore } from './text-on-screen/html-store';
import { CLEARABLE, CLIP_MS, clipUsd, elementsOf, MADE, RENDER_NOTE, stillUsd, wordRangeOf } from './text-on-screen/fields';
import { liveKitDeps } from './text-on-screen/live';
import { livePhotoRoute } from '../toolbox/engines/bank-then-search';
import { CLIP_USD, composeReel, COPY_WRITER_USD, frameWith, IMAGE_USD, makeMedia, newRevId, WRITER_USD, type KitDeps } from './text-on-screen/media';
import { CHECKED_BAND, effective, filesOf, hasDraft, HOOK_SOUNDS, HOUSE_CENTER_Y, readRecord, rawKeyFor, recipeKey, withHookLines, type Draft, type Reel } from './text-on-screen/recipe';

export type { KitDeps } from './text-on-screen/media';

export const TEXT_ON_SCREEN_KIT_STAGE_TAGS = ['copy', 'scene', 'background', 'color', 'motion', 'overlay', 'hook', 'music', 'caption', 'cover'] as const;
const INSTAGRAM_SONG_NOTE =
  'Instagram attaches the song at posting and always plays it from its start, so its timing (start, stop, a change or drop at a moment) cannot be changed. The song and its volume can.';

const GUIDE = {
  steps: [
    'A text on screen reel is one short vertical video made in this order:',
    '1. Copy: the copy writer reads the idea’s sources and writes the words laid over the video, the Instagram caption, the call to action, the viewer stake, the Helios line, hashtags and the sources named. The words come only from the sources.',
    '2. Background: the scene writer describes one still in the reel’s grade; the image model draws it. A band check makes sure the words stay readable. The text engine sets the words on the still.',
    '3. Clip: the motion writer reads the still and writes one camera move and its timed actions; the video model turns the still into one silent 10-second clip. Length is fixed by the video model.',
    '4. Compose: the text engine draws the words as a transparent plate at the clip’s size; ffmpeg lays it over the clean clip, stamps the opening effect on the first frames with its timing pattern, then adds that effect’s sound (frame-exact at 24 fps).',
    '5. Song: a song is picked from Instagram’s trending music; Instagram attaches it at posting with two volumes (song and clip). It always plays from its start.',
    'A change to the words, the cue, the plate or the opening effect re-composes over the stored clean clip (free). A new scene, grade or motion makes a new still and/or clip (paid). Caption, hashtags, song, volumes and cover need nothing re-made.',
  ].join('\n'),
  design: [
    'Words: Inter Medium, white with a black stroke on the noir, orange and green grades, black with a white stroke on paper; sentence case; at most 4 lines of about 24 characters, balanced, centered a little above the middle, inside the band the background check keeps clear.',
    'Grades: noir (dark), paper (light), orange and green (brand color fields). The grade sets the background palette, the band check, the motion and the ink together, so a grade change is a new background and clip.',
    'Opening effects: glitch, color bars, invert, VHS, thermal, blue screen, stamped on the first half second in one of three patterns (double, strobe, tail), each with a matching sound.',
    'A custom plate keeps the house type and follows the Helios palette; it changes only position, size, line height, width, line limits, stroke and ink.',
    'A hand-edited plate (edit_html) is HTML drawn by the browser as a transparent layer over the clip, in place of the text engine; the opening effect and its sound keep their timing.',
  ].join('\n'),
  rules: [
    'Never bends: every number and every quoted phrase in the words and the caption comes from the sources.',
    'House rules (an edit may set them aside; they are reported): the word range for the reel’s kind; the viewer stake at most 20 words; the caption under 2200 characters with a first line under 125; 3 to 5 hashtags; no long dashes, links or first person outside the Helios line; sources are the idea’s own pages; the words sit in the checked band; the ink follows the grade; one song per reel on a calendar day.',
    'Limits that are physical, not house rules: the words must fit the frame; the clip is 10 seconds; the opening effect sits at the start; Instagram plays the song from its start.',
    'A locked reel stays as generated. A reel being made or posting is not changed.',
  ].join('\n'),
  fields: [
    'words/text: the words over the video. words/full_story_cue: the small cue under them (empty = none).',
    'plate/html: the plate as HTML once edit_html changed it (edit_html on the plate or the words); empty = back to the engine plate.',
    'plate/design: the custom text plate; change it with design, whose brief is a JSON object with any of center_y (0.12–0.88 of the height), font_px (36–110), line_height (1–1.8), text_width_px (480–1000), max_lines (1–6), max_chars_per_line (10–40), stroke_px (1–8), fill and stroke (#rrggbb). An empty object is the house plate.',
    'hook/type: the opening effect or none. hook/timing: double, strobe or tail. hook/sound: auto (the effect’s own), none, or another effect’s sound.',
    'look/grade: noir, paper, orange or green. scene/prompt: what the background shows. motion/prompt: the block the video model gets (camera line first, then timed actions).',
    'caption/text, caption/call_to_action, caption/helios_line, caption/viewer_stake, caption/sources (list of name and url), hashtags/list.',
    'music/song: an audio id from browse music. music/song_volume and music/clip_volume: 0–100 (empty = the house mix).',
    'cover/at_ms: the frame of the clip shown as the cover. cover/url: an image link used as the cover instead.',
  ].join('\n'),
};

/** What edit_html's designer gets as the plate's design system: the house look and what a plate is. */
const PLATE_DESIGN_SYSTEM = [
  'TEXT ON SCREEN PLATE',
  'The part is the text plate of a vertical reel: a transparent 1080x1920 layer laid over a moving video clip. Keep the background transparent: the clip shows through everywhere except the words and anything drawn behind them.',
  'The plate root is a 1080x1920 element; position the words inside it. The house plate centers the words at 46% of the height, inside the band from 30% to 62% the background check keeps clear.',
  'The house type is "Inter" (medium, also loaded), with a stroke around the letters so they read over any picture. Keep the words readable on a phone over a busy picture.',
  'The opening effect is stamped on the clip under the plate and is not part of it.',
  GUIDE.design,
].join('\n');

/** Volume from a level in dB (0 dB = 100, full). */
export function volumeOfDb(db: number): number {
  return Math.max(0, Math.min(100, Math.round(100 * Math.pow(10, db / 20))));
}

const countWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** The word range for the reel's kind, set aside when the words leave it (a house rule). */
function wordsAside(r: Reel): SetAside[] {
  const range = wordRangeOf(r);
  const n = countWords(shownWords(r));
  return range && (n < range.min || n > range.max) ? [{ rule: `Text on screen takes ${range.min}–${range.max} words for this kind of reel (now ${n})`, where: 'words' }] : [];
}
const hashtagsAside = (r: Reel): SetAside[] => (r.caption.hashtags.length < 3 || r.caption.hashtags.length > 5 ? [{ rule: 'A reel carries 3–5 hashtags', where: 'hashtags' }] : []);

/** The made still and/or clip in a new draft, as a patch over the made fields (each one names the whole draft). */
function madePatch(d: Draft, parts: ('scene' | 'motion')[]): Patch {
  return parts.map((p) =>
    p === 'scene' ? { path: 'scene/image', value: { url: d.made?.still?.backgroundPath ?? '', made: d } } : { path: 'motion/clip', value: { url: d.made?.clip?.rawKey ?? '', made: d } },
  );
}

/** The custom plate's own set-asides: the words left the checked band, or the ink no longer follows the grade. */
function plateAside(r: Reel): SetAside[] {
  const plate = r.draft.plate;
  const center = plate?.center_y ?? HOUSE_CENTER_Y;
  const aside: SetAside[] = [];
  if (center < CHECKED_BAND[0] || center > CHECKED_BAND[1]) aside.push({ rule: 'The words sit in the band the background check keeps clear', where: 'plate' });
  if (plate?.fill || plate?.stroke) aside.push({ rule: 'The ink follows the grade', where: 'plate' });
  return aside;
}

/**
 * A field with the reel's house rules on it: lists and objects pass to `apply` (hashtags, sources, the plate),
 * empty clears a volume or the cover frame to the house setting, set says what render still makes, and a value
 * reports the house rules it sets aside (the word range, 3–5 hashtags, the plate's band and ink).
 */
function houseRules(f: FieldDef<Reel>): FieldDef<Reel> {
  const p = f.path;
  const asides = p === 'words/text' ? wordsAside : p === 'hashtags/list' ? hashtagsAside : p === 'plate/design' ? plateAside : null;
  return {
    ...f,
    ...(p === 'hashtags/list' || p === 'caption/sources' || p === 'plate/design' ? { accepts: 'json' as const } : {}),
    ...(CLEARABLE.has(p) ? { clearable: true } : {}),
    ...(RENDER_NOTE[p] ? { note: RENDER_NOTE[p] } : {}),
    ...(asides ? { asides } : {}),
  };
}

export function createTextOnScreenKit(deps: KitDeps): RevisionKit {
  const store = deps.store;

  /** The reel as stored, checked for render: a finished video, its words, and nothing blocking a change. */
  async function current(ctx: { q: KitCtx['q']; refs: KitCtx['refs'] }): Promise<Reel> {
    const r = await store.read(ctx.q, ctx.refs);
    if (!r) throw new Error('This text on screen reel could not be found.');
    const why = notReady(r) ?? (await store.blocker(ctx.q, r));
    if (why) throw new Error(why);
    return r;
  }
  function notReady(r: Reel): string | null {
    if (r.videoStatus !== 'ok' || !r.video.path) return 'This text on screen reel has no finished video yet. Try again once it is made.';
    if (r.copyStatus !== 'ok') return 'This text on screen reel has no stored words.';
    return null;
  }
  /** A paid step checks the blocker (locked, being made, posting) before it pays; the save checks it again. */
  const blocked = async (ctx: KitCtx, r: Reel) => {
    const why = await store.blocker(ctx.q, r);
    return why ? failed(why) : null;
  };

  /** The words must fit the frame (a physical limit, checked with the text engine on the background they will sit on). Free. */
  async function fits(r: Reel): Promise<string | null> {
    const e = effective(r);
    const bgKey = r.draft.made?.still?.backgroundPath ?? r.still.backgroundPath;
    if (!bgKey) return 'This reel has no stored background image.';
    const png = await deps.media.readObject(bgKey);
    const fit = await frameWith(deps, png, e.onScreenCopy, e.grade, e.fullStoryCue, e.plate, e.plateHtml);
    return fit.ok ? null : `The words do not fit the frame (${fit.error}). Try fewer or shorter words.`;
  }

  /** One value into one field of a working clone, for the kit's own structural tools (a value already there is kept). */
  function put(r: Reel, p: string, value: unknown): Touched | ToolResult {
    const def = findField(adapter, r, p);
    if (!def) return notFound(`No field ${p} on a text on screen reel.`);
    let v = value;
    if (!(value == null && CLEARABLE.has(p))) {
      const c = validate(value, def);
      if ('note' in c) return bad(c.note);
      v = c.value;
    }
    const why = def.apply(r, v ?? null);
    return why ? bad(`${p}: ${why}`) : { element: def.element, what: def.what };
  }
  const changed = (r: Reel, summary: string, touched: Touched[], extra: Partial<Change<Reel>> = {}): Change<Reel> => ({ next: r, summary, touched, ...extra });

  const adapter: TypeAdapter<Reel> = {
    vertical: 'reels',
    label: 'text on screen',
    stageTags: TEXT_ON_SCREEN_KIT_STAGE_TAGS,
    guide: GUIDE,
    notFor: {
      voice: 'A text on screen reel has no voiceover: its words are on screen, over an Instagram song.',
      swap_item: 'A text on screen reel keeps its idea; change its words with write or set instead.',
      browse: 'A text on screen reel has no photo or voice library: its picture comes from a link, an upload or generate.',
    },

    async load(q, refs) {
      const r = await store.read(q, refs);
      if (!r) return null;
      return { status: await store.status(q, r), recipe: r, files: filesOf(r) };
    },

    /** One guarded write (the video row, its frame, its record and its words are still what was read; not locked, made or posting). */
    async write(ctx, next, prev) {
      const cur = await store.read(ctx.q, ctx.refs);
      if (!cur) return 'This text on screen reel could not be found.';
      // The song pick's row id is made by the save itself; only what the reel holds is compared.
      const held = (r: Reel) => ({ ...r, music: { ...r.music, pickId: null } });
      const stale = staleNote(held(cur), held(prev));
      if (stale) return stale;
      const why = await store.blocker(ctx.q, cur);
      if (why) return why;
      return (await store.save(ctx.q, prev, next)) ? null : 'The reel changed, was locked, or started being made while this ran.';
    },

    elements: (r) => elementsOf(r).map((e) => ({ ...e, fields: e.fields.map(houseRules) })),

    resolveTarget(r, t) {
      const p = t.path ? normPath(t.path) : '';
      const element = p ? p.split('/')[0] : t.element;
      if (!element || !elementsOf(r).some((e) => e.id === element)) return null;
      if (p && !findField(adapter, r, p)) return null;
      return p ? { element, path: p } : { element };
    },

    // Not ready (no finished video or words), or blocked (locked, being made, posting: a database read). Paid
    // engines check the blocker again before they pay, and the save checks it once more.
    guard: async (ctx, r) => notReady(r) ?? (await store.blocker(ctx.q, r)),
    /** write with no target rewrites the words; find and generate make the scene; design is the text plate. */
    defaultTarget: (tool) =>
      tool === 'write' ? { element: 'words' } : tool === 'find' || tool === 'generate' ? { element: 'scene' } : tool === 'design' || tool === 'edit_html' ? { element: 'plate' } : null,
    rules: {
      // generate with no brief re-draws the same scene; design's brief is the plate's settings ({} = the house plate).
      briefOptional: ['generate', 'design'],
      // The plate is not a template with a fixed design: its own set-asides (the checked band, the ink) say what moved.
      designAside: false,
    },

    /** The words must still fit the frame after a change to them, their cue or the plate. */
    async afterChange(_ctx, next, prev) {
      const a = effective(next);
      const b = effective(prev);
      if (a.onScreenCopy === b.onScreenCopy && a.fullStoryCue === b.fullStoryCue && same(a.plate, b.plate)) return;
      const no = await fits(next);
      if (no) throw new Error(no);
    },

    async arrange(_ctx, r, a) {
      if (a.op !== 'cover') return notFor('A text on screen reel is one clip: there are no slides or scenes to add, remove or reorder. Its parts change with set.');
      const at = a.target?.at_ms;
      if (at == null) return bad('arrange cover takes target.at_ms: the frame of the clip to show (or set cover/url for an image).');
      const t = put(r, 'cover/at_ms', at);
      if (isResult(t)) return t;
      r.cover.url = null;
      return changed(r, `Cover: the frame at ${at} ms.`, [t]);
    },

    async time(_ctx, r, a) {
      const what = a.what.toLowerCase();
      if (/music|song/.test(what)) return notFor(INSTAGRAM_SONG_NOTE);
      if (/cover/.test(what)) {
        const t = put(r, 'cover/at_ms', a.op === 'remove' ? null : a.at_ms);
        return isResult(t) ? t : changed(r, a.op === 'remove' ? 'Instagram picks the cover frame.' : `Cover: the frame at ${a.at_ms} ms.`, [t]);
      }
      if (/hook|open|effect|glitch|strobe|double|tail/.test(what)) {
        if (a.op === 'remove') {
          const t = put(r, 'hook/type', 'none');
          return isResult(t) ? t : changed(r, 'No opening effect (shown after render).', [t]);
        }
        if (a.at_ms !== 0) return bad('The opening effect always starts on the first frame (at_ms 0); only its pattern and length can change.');
        const named = (['double', 'strobe', 'tail'] as const).find((x) => what.includes(x));
        const span = a.end_ms != null ? a.end_ms - a.at_ms : null;
        const e = effective(r);
        const timing: HookTiming = named ?? (span != null && span >= 550 ? 'tail' : span != null && e.timing === 'tail' ? 'double' : e.timing);
        const t = put(r, 'hook/timing', timing);
        if (isResult(t)) return t;
        if (e.hook === null) r.draft.hook = r.motion.routed ?? 'glitch';
        return changed(r, `Opening effect timing: ${timing} (shown after render).`, [t]);
      }
      return bad('time on a text on screen reel places the opening effect (what "hook") or the cover frame (what "cover").');
    },

    async score(ctx, r, a) {
      if (a.op === 'sfx') {
        if (a.target?.at_ms) return notFor('The only sound effect on a text on screen reel is the opening effect’s sound, on the first frames.');
        const want = (a.pick ?? a.query ?? '').toLowerCase().trim().replace(/\s+/g, '_');
        const pick = HOOK_SOUNDS.find((s) => s === want) ?? HOOK_SOUNDS.find((s) => want && s.includes(want));
        if (!pick) return bad(`score sfx picks one of ${HOOK_SOUNDS.join(', ')}.`);
        const t = put(r, 'hook/sound', pick);
        return isResult(t) ? t : changed(r, `Opening sound: ${pick} (shown after render).`, [t]);
      }
      if (a.target?.at_ms != null && a.target.at_ms > 0) return notFor(INSTAGRAM_SONG_NOTE);
      if (a.op === 'mix') {
        const which = a.target?.path === 'music/clip_volume' ? 'music/clip_volume' : 'music/song_volume';
        const v = volumeOfDb(Number(a.level_db));
        const t = put(r, which, v);
        return isResult(t) ? t : changed(r, `${which === 'music/song_volume' ? 'Song' : 'Clip'} volume ${v}.`, [t]);
      }
      const song = a.pick ? await store.song(ctx.q, a.pick) : a.query ? ((await store.songs(ctx.q, a.query, 1))[0] ?? null) : null;
      if (!song) return a.pick || a.query ? notFound('No such song in Instagram’s trending music.') : bad('score music needs pick (an audio id from browse music) or query.');
      r.music = { pickId: null, audioId: song.audioId, title: song.title, artist: song.artist };
      if (typeof a.level_db === 'number') r.mix.song = volumeOfDb(a.level_db);
      const taken = await store.songTakenBy(ctx.q, r);
      return changed(r, `Song: ${song.title ?? song.audioId}${song.artist ? ` by ${song.artist}` : ''} (Instagram plays it from its start).`, [{ element: 'music', what: 'sound' }], {
        setAside: taken ? [{ rule: 'One song per reel on a calendar day', where: 'music' }] : undefined,
      });
    },

    pools: {
      music: (ctx, query, limit) => store.songs(ctx.q, query ?? '', limit),
      sfx: async (_ctx, query) =>
        HOOK_SOUNDS.filter((s) => !query || s.includes(query)).map((s) => ({
          id: s,
          note: s === 'auto' ? 'the opening effect’s own sound' : s === 'none' ? 'silent opening' : `the ${s.replace('_', ' ')} sound, in the reel’s timing`,
        })),
    },

    engines: {
      /** The reel's copy writer with the brief as its own note: the words, or the caption part addressed. */
      async writer(ctx, { recipe: r, target, brief }, m) {
        const where = (target.path ?? target.element ?? 'words').split('/')[0];
        const part = where === 'caption' || where === 'hashtags' ? 'caption' : where === 'words' ? 'words' : null;
        if (!part) return bad('write on a text on screen reel rewrites the words (target words) or the caption (target caption or a caption path).');
        const stop = await blocked(ctx, r);
        if (stop) return stop;
        const out = await deps.rewrite(ctx.q, { reel: r, brief, part }, m);
        if (part === 'words') {
          const range = wordRangeOf(r);
          const pick = out.onScreenCopies.find((c) => !range || (countWords(c) >= range.min && countWords(c) <= range.max)) ?? out.onScreenCopies[0];
          if (!pick?.trim()) return failed('The copy writer returned no words.', m.spent);
          return { patch: [{ path: 'words/text', value: pick.trim() }], note: 'The words show after render.' };
        }
        const only = target.path?.startsWith('caption/') ? target.path : null;
        const patch: Patch = [];
        if (!only || only === 'caption/text') patch.push({ path: 'caption/text', value: out.caption.trim() });
        if (!only || only === 'caption/call_to_action') patch.push({ path: 'caption/call_to_action', value: out.callToAction.trim() });
        if (!only || only === 'caption/viewer_stake') patch.push({ path: 'caption/viewer_stake', value: out.viewerStake.trim() });
        if (only === 'caption/helios_line') patch.push({ path: 'caption/helios_line', value: out.builderRead.trim() });
        if (where === 'hashtags') patch.push({ path: 'hashtags/list', value: out.hashtags });
        return { patch };
      },

      /** G6: a custom text plate; the brief is the JSON of text engine settings ({} = the house plate). Never calls a model. */
      async designer(_ctx, { brief }) {
        return { patch: [{ path: 'plate/design', value: brief || '{}' }], note: 'Shown after render.' };
      },

      /** G1: a background the person supplied (link or upload), or one the photo route finds for search words (the photo bank, then the open archives); then a new clip from it. */
      async photo(ctx, { recipe: r, url, attachment, query }, m) {
        if (attachment && attachment.kind !== 'image') return bad('That attachment is not an image on this message.');
        let from = attachment?.url ?? url;
        const words = query?.trim();
        if (!from && words) {
          const hit = await (deps.photoRoute ?? livePhotoRoute)({ what: words, query: words, size: { width: 1080, height: 1920 } });
          if (!hit) return failed(`No photo found for "${words}" in the photo bank or the open archives; try other words.`);
          from = hit.url;
        }
        if (!from) return notFor('find needs search words (query), a link or an uploaded image; use generate for an AI-drawn background.');
        if (!/^https?:\/\//.test(from)) return bad('find needs an http(s) link.');
        const stop = await blocked(ctx, r);
        if (stop) return stop;
        const png = await deps.toVertical(await deps.fetchImage(from));
        const draft = await makeMedia(deps, ctx.q, r, m, { image: false, clip: true, supplied: { png, from } });
        return { patch: madePatch(draft, ['scene', 'motion']) };
      },

      /** image: scene writer → image model → a new clip from it; clip: motion writer (the brief) → video model. */
      async media(ctx, { recipe: r, kind, brief }, m) {
        const stop = await blocked(ctx, r);
        if (stop) return stop;
        if (kind === 'image') {
          const draft = await makeMedia(deps, ctx.q, r, m, { image: true, clip: true, sceneHint: brief || null });
          return { patch: madePatch(draft, ['scene', 'motion']) };
        }
        const base = { ...r, draft: { ...r.draft } };
        delete base.draft.kling; // the brief goes to the motion writer
        const draft = await makeMedia(deps, ctx.q, base, m, { image: !!r.draft.needs?.image, clip: true, motionHint: brief || null });
        return { patch: madePatch(draft, ['motion']) };
      },
    },

    estimates: {
      write: () => COPY_WRITER_USD,
      // The still and the clip are priced once per cost call (stillUsd/clipUsd): generate makes the media sets asked for.
      find: (a, _post, plan) => (a.url || a.attachment_id || a.query?.trim() ? WRITER_USD + clipUsd(plan) : 0),
      generate: (a, _post, plan) => WRITER_USD + (a.kind === 'image' ? stillUsd(plan) : clipUsd(plan)),
    },

    async snapshot(q, refs) {
      const r = await store.read(q, refs);
      if (!r) throw new Error('This text on screen reel could not be found.');
      return { recipe: r, files: filesOf(r) };
    },

    async restore(q, refs, snap) {
      const cur = await store.read(q, refs);
      if (!cur) throw new Error('The text on screen reel is gone.');
      const target = snap.recipe as Reel;
      if (!target?.videoId || target.videoId !== cur.videoId) throw new Error('This snapshot is not of this text on screen reel.');
      if (recipeKey(cur) === recipeKey(target)) return; // idempotent
      const after: Reel = clone(target);
      let newVisual: Parameters<KitDeps['store']['save']>[3] = undefined;
      if (target.still.visualJobId && target.still.visualJobId !== cur.still.visualJobId) {
        // A COPY of the old frame row, so the idea's newest frame row is the restored one.
        const row = await store.visualRow(q, target.still.visualJobId);
        if (!row) throw new Error('The frame this text on screen reel is being restored to is gone.');
        const id = randomUUID();
        after.still.visualJobId = id;
        newVisual = { newVisual: { ...row, id } };
      }
      if (!(await store.save(q, cur, after, newVisual))) {
        throw new Error('The text on screen reel changed, is locked, is posting, or is being made right now, so it was not restored.');
      }
    },

    async factCheck(ctx, targets?: Target[]) {
      const r = await store.read(ctx.q, ctx.refs);
      if (!r) return { hard: ['This text on screen reel could not be found.'], soft: [] };
      const src = await store.sources(ctx.q, r.postIdeaId);
      return factCheckReel(r, src.text, targets);
    },

    async typeChecks(ctx) {
      const r = await store.read(ctx.q, ctx.refs);
      if (!r) return { hard: ['This text on screen reel could not be found.'], soft: [] };
      const [src, taken] = await Promise.all([store.sources(ctx.q, r.postIdeaId), store.songTakenBy(ctx.q, r)]);
      return typeChecksReel(r, src.urls, taken);
    },

    render,

    async view(ctx, target, atMs) {
      const r = await store.read(ctx.q, ctx.refs);
      if (!r) return [];
      const at = atMs ?? target?.at_ms;
      if (at != null && r.video.path) {
        const work = await deps.media.workDir();
        const out = path.join(work.dir, `at-${at}.png`);
        await deps.grabFrame(r.video.path, Math.max(0, Math.min(CLIP_MS, at)), out);
        return [out];
      }
      const el = (target?.path ?? target?.element ?? '').split('/')[0];
      if (el === 'scene' && r.still.backgroundPath) return [await deps.signUrl(r.still.backgroundPath)];
      return r.still.framePath ? [await deps.signUrl(r.still.framePath)] : [];
    },

    unschedule: (q, refs) => createTextOnScreenDescription(deps.media).unschedule(q, refs),
  };

  /** Makes what `set` left, re-composes the reel and commits the draft. Every file it writes has a new name. */
  async function render(ctx: KitCtx, _touched: Touched[]) {
    let r = await current(ctx);
    const images = async (frame: string | null) => (frame ? [await deps.signUrl(frame)] : []);
    if (!hasDraft(r.draft)) return { files: filesOf(r), images: await images(r.still.framePath) };
    const m = metered(ctx.meter);
    if (r.draft.needs?.image || r.draft.needs?.clip) {
      const draft = await makeMedia(deps, ctx.q, r, m, { image: !!r.draft.needs.image, clip: true });
      if (!(await store.save(ctx.q, r, { ...r, draft }))) throw new Error('The reel changed while its new media was made.');
      r = { ...r, draft };
    }
    const e = effective(r);
    const made = r.draft.made ?? {};
    const work = await deps.media.workDir();
    try {
      const clean = path.join(work.dir, 'clean.mp4');
      let found = false;
      if (made.clip) found = await deps.media.readClip(made.clip.rawKey, clean);
      else {
        const stored = rawKeyFor(r.video.path!);
        found = (stored ? await deps.media.readClip(stored, clean) : false) || (r.video.higgsfieldJobId ? await deps.media.falClip(r.video.higgsfieldJobId, clean) : false);
      }
      if (!found) throw new Error('This reel has no clean clip (the video before its words) stored. Generate a new clip to change what the video shows.');
      const bg = await deps.media.readObject(made.still?.backgroundPath ?? r.still.backgroundPath!);
      const frame = await frameWith(deps, bg, e.onScreenCopy, e.grade, e.fullStoryCue, e.plate, e.plateHtml);
      if (!frame.ok) throw new Error(`The words do not fit the frame (${frame.error}).`);
      const reel = await composeReel(deps, { clip: clean, copy: e.onScreenCopy, workDir: work.dir, profile: e.grade, cue: e.fullStoryCue, hook: e.hook, timing: e.timing, hookSound: e.hookSound, plate: e.plate, html: e.plateHtml });
      const id = made.clip?.id ?? newRevId(deps);
      const videoKey = `${r.videoId}/reel.rev${id}.mp4`;
      const rawKey = made.clip?.rawKey ?? `${r.videoId}/raw.rev${id}.mp4`;
      const visualId = randomUUID();
      const frameKey = `${visualId}/frame.png`;
      await deps.media.storeBuffer(frameKey, frame.png, 'image/png');
      if (!made.clip) await deps.media.storeFile(rawKey, clean, 'video/mp4');
      await deps.media.storeFile(videoKey, reel.videoPath, 'video/mp4');
      const record = made.clip
        ? motionRecord(e.hook, made.clip.motion, e.timing, e.hook ? { routedHook: e.hook, sfx: reel.sfx } : undefined)
        : withHookLines(r.motion.record, e.hook, e.timing, reel.sfx);
      const rec = readRecord(record);
      const after: Reel = {
        ...r,
        words: { onScreenCopy: e.onScreenCopy, fullStoryCue: e.fullStoryCue },
        still: {
          ...r.still,
          visualJobId: visualId,
          scene: e.scene,
          grade: e.grade,
          backgroundPath: made.still?.backgroundPath ?? r.still.backgroundPath,
          framePath: frameKey,
          imagePrompt: made.still?.imagePrompt ?? r.still.imagePrompt,
          render: { ...(made.still?.render ?? r.still.render), lines: frame.lines, colorProfile: e.grade, ...(e.plate ? { plate: e.plate } : {}) },
        },
        motion: { record, kling: rec.kling, hook: e.hook, routed: rec.routed, timing: e.timing },
        video: { path: videoKey, higgsfieldJobId: made.clip?.higgsfieldJobId ?? r.video.higgsfieldJobId },
        hookSound: e.hookSound,
        plate: e.plate,
        plateHtml: e.plateHtml,
        draft: {},
      };
      const ok = await store.save(ctx.q, r, after, {
        newVisual: {
          id: visualId,
          category: r.still.category,
          story: r.still.story,
          onScreenCopy: e.onScreenCopy,
          scene: e.scene,
          imagePrompt: after.still.imagePrompt,
          backgroundPath: after.still.backgroundPath!,
          framePath: frameKey,
          qa: made.still?.qa ?? null,
          render: after.still.render,
          warnings: [...(made.still?.warnings ?? []), ...frame.warnings, ...reel.warnings],
          usd: made.still?.usd ?? 0,
        },
      });
      if (!ok) throw new Error('The reel changed, was locked, or started being made while it rendered, so nothing was committed.');
      return { files: filesOf(after), images: await images(frameKey) };
    } finally {
      await work.done().catch(() => {});
    }
  }

  return withHtml(createKit(adapter), plateHtmlStore(adapter), deps.designHtml, PLATE_DESIGN_SYSTEM, DESIGN_ESTIMATE_USD);
}

/** The live kit. Its deps load every service lazily, so importing this file loads no client. */
export const textOnScreenKit: RevisionKit = createTextOnScreenKit(liveKitDeps);
