/**
 * Text on screen kit: every element of one reel with every editable field, as toolbox FieldDefs (the view the
 * agent reads is built from these). Fields the video shows (words, cue, plate, hook, grade, scene, motion) write
 * the draft and read through `effective()`; render commits the draft. A grade, scene or motion change marks the
 * new still and/or clip render must make, and its `knockOnUsd` prices them.
 *
 * Lists and objects (hashtags, sources, the plate) travel as JSON text (the shared kinds carry no list), and
 * `apply` parses them. `scene/image` and `motion/clip` are made, not typed: only the kit's media engines patch
 * them, with `{ url, made }` (the new draft holding the made still and/or clip).
 */
import { textArtifacts } from '@/lib/reels/copy/clean-text';
import { ON_SCREEN_WORD_RANGE } from '@/lib/reels/copy/report';
import type { BucketId } from '@/lib/reels/scoring/decide';
import { COLOR_PROFILES, type ColorProfile } from '@/lib/reels/visual/color';
import { HOOK_TIMING_IDS, HOOKS, type Hook, type HookTiming } from '@/lib/reels/visual/hook';
import { parseMotionPrompt } from '@/lib/reels/visual/motion-prompt';

import { onceUsd, type CostPlan } from '../../kit';
import type { ElementDef, FieldDef } from '../../toolbox';

import { CLIP_USD, IMAGE_USD, WRITER_USD } from './media';
import { effective, hasDraft, HOOK_SOUNDS, parsePlateDesign, type Draft, type HookSound, type Reel, type Source } from './recipe';

/** The clip is 10 s (lib/reels/config.ts KLING_CLIP_SECONDS); a cover frame lies inside it. */
export const CLIP_MS = 10_000;
/** A new still and the clip made from it (scene writer, image model, video model). */
export const NEW_STILL_USD = IMAGE_USD + WRITER_USD + CLIP_USD;

/**
 * Render makes one new still and one new clip however many fields ask for them (`newStill` sets one flag), so within
 * one cost call each is priced once: a new grade, background and camera move together are one still and one clip.
 */
export const stillUsd = (plan?: CostPlan) => onceUsd(plan, 'tos:still', IMAGE_USD + WRITER_USD) + clipUsd(plan);
export const clipUsd = (plan?: CostPlan) => onceUsd(plan, 'tos:clip', CLIP_USD);

/** Number and time fields where empty means "the house setting" (the shared kinds need a value). */
export const CLEARABLE = new Set(['music/song_volume', 'music/clip_volume', 'cover/at_ms']);
/** Fields only the kit's media engines write. */
export const MADE = new Set(['scene/image', 'motion/clip']);
/** What render still has to make or show, by path (said in set's summary). */
export const RENDER_NOTE: Record<string, string> = {
  'words/text': 'shown after render',
  'words/full_story_cue': 'shown after render',
  'plate/design': 'shown after render',
  'plate/html': 'shown after render',
  'hook/type': 'shown after render',
  'hook/timing': 'shown after render',
  'hook/sound': 'shown after render',
  'look/grade': 'render draws a new background and clip',
  'scene/prompt': 'render draws a new background and clip',
  'motion/prompt': 'render makes a new clip',
};

export function wordRangeOf(r: Reel): { min: number; max: number } | null {
  return r.bucket && r.bucket in ON_SCREEN_WORD_RANGE ? ON_SCREEN_WORD_RANGE[r.bucket as BucketId] : null;
}

/** Text from a value (`set` and the engines hand JSON text for lists and objects). */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const fromJson = (v: unknown): unknown => {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!/^[[{]/.test(s)) return v;
  try {
    return JSON.parse(s);
  } catch {
    return v;
  }
};

/** A made-media value: the new draft from the kit's media engine. */
const madeDraft = (v: unknown): Draft | null => {
  const o = v && typeof v === 'object' ? (v as { made?: unknown }) : null;
  return o?.made && typeof o.made === 'object' ? (JSON.parse(JSON.stringify(o.made)) as Draft) : null;
};

type F = FieldDef<Reel>;
const field = (path: string, kind: F['kind'], what: F['what'], get: F['get'], apply: F['apply'], extra: Partial<F> = {}): F => ({
  path,
  kind,
  what,
  element: path.split('/')[0],
  get,
  apply,
  ...extra,
});

export function elementsOf(r: Reel): ElementDef<Reel>[] {
  const e = effective(r);
  const pending = hasDraft(r.draft) ? ' (changed; shows after render)' : '';
  const range = wordRangeOf(r);
  const wordsLimit = range ? `${range.min}–${range.max} words (house rule); at most 4 lines of 24 characters must fit` : 'at most 4 lines of 24 characters must fit';
  const newStill = (x: Reel) => {
    delete x.draft.made;
    x.draft.needs = { image: true, clip: true };
  };
  const made = (path: string) =>
    field(
      path,
      'media',
      'media',
      (x) => (path === 'scene/image' ? (x.draft.made?.still?.backgroundPath ?? x.still.backgroundPath) : x.video.path),
      (x, v) => {
        const d = madeDraft(v);
        if (!d) return 'it is made, not typed: use find (a supplied image) or generate.';
        x.draft = d;
        return null;
      },
    );
  const captionText = (path: string, key: 'text' | 'callToAction' | 'builderRead' | 'viewerStake', extra: Partial<F> = {}) =>
    field(
      path,
      'text',
      'words',
      (x) => x.caption[key],
      (x, v) => {
        x.caption[key] = text(v);
        return null;
      },
      { facts: key !== 'builderRead', ...extra },
    );
  const volume = (path: string, key: 'song' | 'clip', limit: string) =>
    field(
      path,
      'number',
      'sound',
      (x) => x.mix[key],
      (x, v) => {
        if (v != null && !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100)) return 'it is a whole number from 0 to 100 (empty = the house mix).';
        x.mix[key] = (v as number | null) ?? null;
        return null;
      },
      { limit },
    );

  return [
    {
      id: 'words',
      kind: 'text_on_screen',
      label: `The words laid over the video${pending}`,
      fields: [
        field(
          'words/text',
          'text',
          'words',
          (x) => effective(x).onScreenCopy,
          (x, v) => {
            const t = text(v);
            if (!t) return 'it needs the new words.';
            const art = textArtifacts(t);
            if (art.length) return `the words carry ${art.join(' and ')}, which would show on the video.`;
            if (t === effective(x).onScreenCopy) return 'the text on screen already says that.';
            x.draft.onScreenCopy = t;
            return null;
          },
          { limit: wordsLimit, facts: true },
        ),
        field(
          'words/full_story_cue',
          'text',
          'words',
          (x) => effective(x).fullStoryCue,
          (x, v) => {
            x.draft.fullStoryCue = text(v) || null;
            return null;
          },
          { limit: 'empty = no cue under the words' },
        ),
      ],
    },
    {
      id: 'plate',
      kind: 'text_plate',
      label: e.plateHtml
        ? 'Hand-edited text plate (HTML drawn over the clip; change it with edit_html)'
        : e.plate && Object.keys(e.plate).length
          ? 'Custom text plate (how the words sit on the clip)'
          : 'House text plate (how the words sit on the clip)',
      fields: [
        field(
          'plate/design',
          'text',
          'look',
          (x) => effective(x).plate ?? {},
          (x, v) => {
            const parsed = parsePlateDesign(v === '' || v == null ? {} : v);
            if (!parsed.ok) return `${parsed.problems.join('; ')}.`;
            x.draft.plate = Object.keys(parsed.design).length ? parsed.design : null;
            return null;
          },
          { limit: 'change with design; {} = the house plate', design: true },
        ),
        field(
          'plate/html',
          'text',
          'look',
          (x) => effective(x).plateHtml ?? '',
          (x, v) => {
            // Only a clear is set here (back to the engine's plate, and the mark goes with it); new HTML goes through
            // edit_html, which checks it.
            if (v != null && v !== '') return 'change the plate HTML with edit_html; set takes only empty (back to the engine plate).';
            // The committed HTML is cleared by render; HTML only in the draft simply goes.
            if (x.plateHtml) x.draft.plateHtml = null;
            else delete x.draft.plateHtml;
            x.handEdited = x.handEdited.filter((el) => el !== 'plate');
            return null;
          },
          { limit: 'the hand-edited plate HTML; change it with edit_html; empty = back to the engine plate' },
        ),
      ],
    },
    {
      id: 'hook',
      kind: 'opening_effect',
      label: 'The opening effect stamped on the first frames, and its sound',
      fields: [
        field(
          'hook/type',
          'enum',
          'look',
          (x) => effective(x).hook ?? 'none',
          (x, v) => {
            x.draft.hook = v === 'none' ? null : (v as Hook);
            return null;
          },
          { options: [...HOOKS, 'none'] },
        ),
        field(
          'hook/timing',
          'enum',
          'timing',
          (x) => effective(x).timing,
          (x, v) => {
            x.draft.timing = v as HookTiming;
            return null;
          },
          { options: [...HOOK_TIMING_IDS], limit: 'double 0.5 s, strobe 0.5 s, tail 0.6 s, always from the first frame' },
        ),
        field(
          'hook/sound',
          'enum',
          'sound',
          (x) => effective(x).hookSound,
          (x, v) => {
            x.draft.hookSound = v as HookSound;
            return null;
          },
          { options: [...HOOK_SOUNDS], limit: 'auto = the effect’s own sound' },
        ),
      ],
    },
    {
      id: 'look',
      kind: 'grade',
      label: 'The color grade of the whole reel (background palette, band check, motion and ink)',
      fields: [
        field(
          'look/grade',
          'enum',
          'look',
          (x) => effective(x).grade,
          (x, v) => {
            x.draft.grade = v as ColorProfile;
            newStill(x);
            return null;
          },
          { options: [...COLOR_PROFILES], limit: 'a new grade draws a new background and clip', knockOnUsd: (_v, _r, plan) => stillUsd(plan) },
        ),
      ],
    },
    {
      id: 'scene',
      kind: 'background',
      label: 'The background still the clip starts from',
      fields: [
        field(
          'scene/prompt',
          'text',
          'media',
          (x) => effective(x).scene,
          (x, v) => {
            const t = text(v);
            if (!t) return 'it needs the new scene.';
            x.draft.scene = t;
            newStill(x);
            return null;
          },
          { limit: 'a new prompt draws a new background and clip', knockOnUsd: (_v, _r, plan) => stillUsd(plan) },
        ),
        made('scene/image'),
      ],
    },
    {
      id: 'motion',
      kind: 'clip',
      label: 'The 10 s clip made from the still (its movement)',
      fields: [
        field(
          'motion/prompt',
          'text',
          'media',
          (x) => effective(x).kling,
          (x, v) => {
            const t = text(v);
            if (!t) return 'it needs the new block.';
            x.draft.kling = parseMotionPrompt(t, effective(x).grade).text;
            if (x.draft.made) delete x.draft.made.clip;
            x.draft.needs = { ...(x.draft.needs ?? {}), clip: true };
            return null;
          },
          { limit: 'a new prompt makes a new clip; length is fixed at 10 s by the video model', knockOnUsd: (_v, _r, plan) => clipUsd(plan) },
        ),
        made('motion/clip'),
      ],
    },
    {
      id: 'caption',
      kind: 'instagram_caption',
      label: 'The Instagram caption (posted as: caption, call to action, Helios line, hashtags)',
      fields: [
        captionText('caption/text', 'text', { limit: 'whole post under 2200 characters; first line under 125' }),
        captionText('caption/call_to_action', 'callToAction'),
        captionText('caption/helios_line', 'builderRead'),
        captionText('caption/viewer_stake', 'viewerStake', { limit: 'up to 20 words (house rule)' }),
        field(
          'caption/sources',
          'text',
          'words',
          (x) => x.caption.sources,
          (x, v) => {
            const list = fromJson(v);
            const okSource = (s: unknown) => !!s && typeof s === 'object' && typeof (s as Source).name === 'string' && typeof (s as Source).url === 'string' && /^https?:\/\//.test((s as Source).url);
            if (!Array.isArray(list) || !list.every(okSource)) return 'it is a list of { name, url } with http(s) links.';
            x.caption.sources = (list as Source[]).map((s) => ({ name: String(s.name).trim(), url: String(s.url).trim() }));
            return null;
          },
          { limit: 'list of { name, url }' },
        ),
      ],
    },
    {
      id: 'hashtags',
      kind: 'hashtags',
      label: 'Hashtags',
      fields: [
        field(
          'hashtags/list',
          'text',
          'words',
          (x) => x.caption.hashtags,
          (x, v) => {
            const parsed = fromJson(v);
            const raw = Array.isArray(parsed) ? parsed : typeof parsed === 'string' ? parsed.split(/[\s,]+/) : null;
            if (!raw || !raw.every((h) => typeof h === 'string')) return 'it is a list of hashtags.';
            const tags = [...new Set((raw as string[]).map((h) => h.trim()).filter(Boolean).map((h) => (h.startsWith('#') ? h : `#${h}`)))];
            if (tags.some((h) => !/^#[\p{L}\p{N}_]+$/u.test(h))) return 'a hashtag is one word of letters, digits or underscores.';
            x.caption.hashtags = tags;
            return null;
          },
          { limit: '3–5 (house rule)' },
        ),
      ],
    },
    {
      id: 'music',
      kind: 'instagram_song',
      label: 'The song Instagram attaches (it always plays from its start)',
      fields: [
        field('music/song', 'enum', 'sound', (x) => x.music.audioId, () => null, {
          limit: r.music.title ? `${r.music.title}${r.music.artist ? ` by ${r.music.artist}` : ''}; pick another from browse music` : 'pick from browse music',
          locked: 'change the song with score { op: "music", pick } (it checks the song exists).',
        }),
        volume('music/song_volume', 'song', '0–100; empty = house mix'),
        volume('music/clip_volume', 'clip', '0–100 (the hook sound); empty = house mix'),
      ],
    },
    {
      id: 'cover',
      kind: 'cover',
      label: 'The cover Instagram shows',
      fields: [
        field(
          'cover/at_ms',
          'time',
          'structure',
          (x) => x.cover.atMs,
          (x, v) => {
            if (v != null && !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= CLIP_MS)) return `it is a whole number of ms from 0 to ${CLIP_MS} (empty = Instagram picks).`;
            x.cover.atMs = (v as number | null) ?? null;
            return null;
          },
          { limit: '0–10000 ms; empty = Instagram picks' },
        ),
        field(
          'cover/url',
          'media',
          'structure',
          (x) => x.cover.url,
          (x, v) => {
            if (v != null && !(typeof v === 'string' && /^https:\/\/\S+$/.test(v.trim()))) return 'it is an https image link (empty = none).';
            x.cover.url = v == null ? null : (v as string).trim();
            return null;
          },
          { limit: 'an https image link; empty = none' },
        ),
      ],
    },
  ];
}
