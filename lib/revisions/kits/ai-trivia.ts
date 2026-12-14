/**
 * The AI Trivia kit ("Are you smarter than AI?", vertical `ai_trivia`). Contract: CONTRACT.md §4.
 *
 * A set is one question drawn as two video frames (the question clip, 10 s, then the answer clip, 5 s); both frames
 * carry the whole question. Today revisions are refused here. This kit edits the question's copy on both frames (and
 * the set payload's copy of it) at once, the critter's direction, the opponent's label, the sound, the clip trims and
 * a custom design layer, and its single-post rebuild (G4, `render`) redraws both clips with the series' own renderer
 * (fit, seam, fixed show sound, delivery checks), then applies the edit pass (ai-trivia/edit.ts) and stores both MP4s
 * and posters under new keys.
 *
 * Never bends: the trivia check (trivia-check@5, web search) on any change to the question, its options, its answer
 * or its answer line; the opponent's pick is what the model answered and is not hand-set.
 */

import { EMOJI_RUN } from '@/lib/stories/render/emoji';
import type { QuestionData, TriviaCopy, TriviaLetter } from '@/lib/stories/render/types';
import { ANCHORS, SPOTS, critterProblems, type CritterBeat, type CritterDirection } from '@/lib/stories/trivia/render/critter';
import { LIMITS } from '@/lib/stories/trivia/validate';
import { OPTION_COUNT, poolKeyOf, type TriviaPoolPayload, type TriviaSetPayload } from '@/lib/stories/trivia/types';

import type { CheckResult, RevisionKit, SetAside, ToolResult, Touched } from '../kit';
import { adapterElementOf, bad, createKit, errText, failed, metered, notFound, withHtml, type Change, type Patch, type TypeAdapter } from '../toolbox';
import { htmlText } from '../toolbox/engines/designer';

import { slideAdds, TRIVIA_HTML_DESIGN_SYSTEM, triviaHtmlStore } from './ai-trivia/html-store';
import { clipArgs, editOf, editProblems, needsPass, posterArgs, Q_MS, SHOW_MS, type TriviaEdit } from './ai-trivia/edit';
import { DESIGN_ESTIMATE_USD, revKey, saveRender, signAll, storiesBase, storiesDesigner, storiesField, storiesTarget } from './stories/common';
import type { TriviaOwn } from './ai-trivia/repeats';
import type { StoriesKitDeps, TriviaText } from './stories/deps';
import { liveStoriesKitDeps } from './stories/live';
import { asNumber, asText, clone, field, frameOf, handEditedHtml, lockSent, overlayOf, readRecipe, setIdOf, type ElementDef, type FieldDef, type FrameRec, type SetRecipe } from './stories/recipe';

export const TRIVIA_STAGE_TAGS = ['pick', 'check', 'direct', 'render'] as const;
/** The trivia check with up to 3 web searches (Sonnet + $0.01 a search), rounded up. */
export const TRIVIA_CHECK_USD = 0.08;
/** The writer call alone: the trivia check after it is the kit's factCheck, priced once by the agent (factCheckUsd). */
export const TRIVIA_WRITE_USD = 0.06;
/** The critter direction a swapped question gets (one small call). */
export const TRIVIA_DIRECT_USD = 0.03;
/** swap_item tries this many pool questions through the trivia check before giving up. */
export const TRIVIA_SWAP_TRIES = 3;
/**
 * swap_item at what it usually costs (Tommy, 2026-12-13: "Always the real cost"): the first pool question checked,
 * then the critter directed. A question that fails its check costs one more check per try, up to TRIVIA_SWAP_TRIES.
 */
export const TRIVIA_SWAP_USD = Math.round((TRIVIA_CHECK_USD + TRIVIA_DIRECT_USD) * 100) / 100;
export const LETTERS: TriviaLetter[] = ['A', 'B', 'C', 'D'];
export const BODIES = ['orange', 'green', 'ink', 'white'];
const EMOJI = new RegExp(EMOJI_RUN.source, 'u');
const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
const POST = 'question';
const SOUND = 'sound';
const CRITTER = 'critter';

type Copy = TriviaCopy & { role: 'question' | 'answer'; overlay?: unknown };

const copyOf = (r: SetRecipe): Copy | null => (r.frames.find((f) => f.role === 'question')?.copy as Copy | undefined) ?? (r.frames.find((f) => f.role === 'answer')?.copy as Copy | undefined) ?? null;
const textOf = (c: TriviaCopy, sources: string[] = []): TriviaText => ({ question: c.question, options: c.options.map((o) => ({ ...o })), correct: c.correct, answerLine: c.answerLine, sources });
const triviaPayload = (r: SetRecipe) => r.set.payload.trivia as TriviaSetPayload | undefined;
/** Every pool key this set has held: its question's, and any a swap took or replaced. */
const swapKeys = (r: SetRecipe) =>
  Array.isArray(r.set.payload.revision_swaps) ? (r.set.payload.revision_swaps as Array<{ pool?: string; from?: string | null; to?: string }>).flatMap((x) => [x.pool, x.from, x.to]).filter((k): k is string => Boolean(k)) : [];
/** This set's own questions, left out of the trivia check's earlier list (the set's question was pulled for it). */
const ownOf = (r: SetRecipe, q?: { cellId: string; n?: number }): TriviaOwn => {
  const cur = triviaPayload(r)?.q;
  const keys = [q, cur].filter((x): x is { cellId: string; n?: number } => !!x?.cellId).map((x) => poolKeyOf(x));
  return { keys: [...new Set([...keys, ...swapKeys(r)])], cellId: (q ?? cur)?.cellId ?? null };
};

/**
 * A swap candidate's own key only: the set's current question (and any it swapped away) stays in the earlier list,
 * because the person asked for a different question, so a candidate with the same fact is still caught.
 */
const swapOwnOf = (q: { cellId: string; n?: number }): TriviaOwn => ({ keys: [poolKeyOf(q)], cellId: q.cellId });

/** Write the question's shared copy to both frames and the payload's copy of the question. Keeps each frame's own role and overlay. */
function putShared(r: SetRecipe, edit: (c: TriviaCopy) => string | null): string | null {
  const base = copyOf(r);
  if (!base) return 'this set has no question frame';
  const next = clone(base) as TriviaCopy;
  const why = edit(next);
  if (why) return why;
  for (const [i, f] of r.frames.entries()) {
    if (f.role !== 'question' && f.role !== 'answer') continue;
    const own = f.copy as Copy;
    const { question, options, correct, answerLine, critter, opponent } = next;
    const copy: Copy = { ...own, question, options, correct, answerLine };
    if (critter) copy.critter = critter;
    else delete copy.critter;
    if (opponent) copy.opponent = opponent;
    else delete copy.opponent;
    r.frames[i] = { ...f, copy: copy as unknown as QuestionData };
  }
  const t = triviaPayload(r);
  if (t?.q) {
    t.q = { ...t.q, question: next.question, options: next.options.filter((o) => o.letter !== 'D') as typeof t.q.options, correct: next.correct as typeof t.q.correct, answerLine: next.answerLine };
    if (t.opponent && next.opponent) t.opponent = { ...t.opponent, label: next.opponent.label };
  }
  return null;
}

function putEdit(r: SetRecipe, edit: (e: TriviaEdit) => string | null): string | null {
  const e = clone(editOf(r.set.payload));
  const why = edit(e);
  if (why) return why;
  const bad = editProblems(e);
  if (bad.length) return bad.join('; ');
  r.set.payload.trivia_edit = e;
  return null;
}

function copyFields(r: SetRecipe): FieldDef[] {
  const c = copyOf(r);
  if (!c) return [];
  const words = (path: string, value: string, limit: number, set: (c: TriviaCopy, s: string) => void) =>
    field(path, 'text', value, POST, 'words', (rr, v) => putShared(rr, (cc) => {
      const s = asText(v);
      if (!s) return 'text, not empty';
      set(cc, s);
      return null;
    }), { facts: true, limit: `at most ${limit} characters; no "!" or emoji` });
  const out: FieldDef[] = [
    words('question', c.question, LIMITS.question, (cc, s) => { cc.question = s; }),
    ...c.options.map((o, i) => words(`options/${i}/text`, o.text, LIMITS.option, (cc, s) => { cc.options[i] = { ...cc.options[i]!, text: s }; })),
    field('correct', 'enum', c.correct, POST, 'words', (rr, v) => putShared(rr, (cc) => {
      const s = asText(v)?.toUpperCase() as TriviaLetter | undefined;
      if (!s || !cc.options.some((o) => o.letter === s)) return `one of the option letters (${cc.options.map((o) => o.letter).join(', ')})`;
      cc.correct = s;
      return null;
    }), { options: c.options.map((o) => o.letter), facts: true }),
    words('answer_line', c.answerLine, LIMITS.answerLine, (cc, s) => { cc.answerLine = s; }),
  ];
  if (c.opponent) {
    out.push(field('opponent/label', 'text', c.opponent.label, POST, 'words', (rr, v) => putShared(rr, (cc) => {
      const s = asText(v);
      if (!s) return 'text, not empty';
      cc.opponent = { ...cc.opponent!, label: s };
      return null;
    })));
  }
  return lockSent(out, ...r.frames);
}

/**
 * How many options the question has (not listed in read_post; the trivia writer's rewrite sets it when it changes the
 * count): fewer drops the last ones, more adds empty ones for their text to fill.
 */
function countField(r: SetRecipe): FieldDef | null {
  const c = copyOf(r);
  if (!c) return null;
  return lockSent([field('options/count', 'number', c.options.length, POST, 'words', (rr, v) => putShared(rr, (cc) => {
    const n = asNumber(v);
    if (n === null || !Number.isInteger(n) || n < 2 || n > LETTERS.length) return `a whole number from 2 to ${LETTERS.length}`;
    cc.options = LETTERS.slice(0, n).map((letter, i) => cc.options[i] ?? { letter, text: '' });
    return null;
  }), { facts: true })], ...r.frames)[0]!;
}

function critterFields(r: SetRecipe): FieldDef[] {
  const c = copyOf(r);
  if (!c) return [];
  const d = c.critter;
  const put = (edit: (d: CritterDirection) => string | null) => (rr: SetRecipe, _v: unknown) => putShared(rr, (cc) => {
    if (!cc.critter) return 'this set has no critter direction (the renderer draws its default); set critter/spot first';
    const next = clone(cc.critter);
    const why = edit(next);
    if (why) return why;
    cc.critter = next;
    return null;
  });
  const out: FieldDef[] = [];
  out.push(field('critter/spot', 'enum', d?.spot ?? 'sign-right', CRITTER, 'look', (rr, v) => putShared(rr, (cc) => {
    const s = asText(v) as CritterDirection['spot'] | null;
    if (!s || !SPOTS.includes(s)) return SPOTS.join(' or ');
    cc.critter = { ...(cc.critter ?? { question: [], answer: [] }), spot: s } as CritterDirection;
    return null;
  }), { options: [...SPOTS] }));
  if (!d) return out;
  out.push(
    field('critter/body', 'enum', d.body ?? 'green', CRITTER, 'look', (rr, v) => put((x) => { const s = asText(v); if (!s || !BODIES.includes(s)) return BODIES.join(', '); x.body = s; return null; })(rr, v), { options: BODIES }),
    field('critter/head', 'text', d.head ?? '', CRITTER, 'look', (rr, v) => put((x) => { const s = asText(v); if (s) x.head = s; else delete x.head; return null; })(rr, v), { limit: 'a wear.js head piece, or empty' }),
    field('critter/hand', 'text', d.hand ?? '', CRITTER, 'look', (rr, v) => put((x) => { const s = asText(v); if (s) x.hand = s; else delete x.hand; return null; })(rr, v), { limit: 'a wear.js hand prop, or empty' }),
  );
  for (const role of ['question', 'answer'] as const) {
    d[role].forEach((b, i) => {
      for (const k of ['mood', 'motion', 'state', 'lookAt', 'point'] as const) {
        out.push(field(`critter/${role}/${i}/${k}`, k === 'lookAt' || k === 'point' ? 'enum' : 'text', b[k] ?? '', CRITTER, 'look', (rr, v) => put((x) => {
          const s = asText(v);
          const beat = x[role][i] as CritterBeat;
          if (!beat) return 'no such beat';
          if ((k === 'lookAt' || k === 'point') && s && !(ANCHORS as readonly string[]).includes(s)) return ANCHORS.join(', ');
          if (s) (beat as Record<string, unknown>)[k] = s;
          else delete (beat as Record<string, unknown>)[k];
          return null;
        })(rr, v), k === 'lookAt' || k === 'point' ? { options: [...ANCHORS] } : {}));
      }
    });
  }
  return lockSent(out, ...r.frames);
}

function soundFields(r: SetRecipe): FieldDef[] {
  const e = editOf(r.set.payload);
  const out: FieldDef[] = [
    field('sound/show_db', 'number', e.show_db ?? 0, SOUND, 'sound', (rr, v) => putEdit(rr, (x) => { const n = asNumber(v); if (n === null || n < -60 || n > 12) return 'decibels from -60 to 12'; x.show_db = n; return null; })),
    field('timing/question_start_ms', 'time', e.question_start_ms ?? 0, SOUND, 'timing', (rr, v) => putEdit(rr, (x) => { const n = asNumber(v); if (n === null) return 'ms'; x.question_start_ms = n; return null; }), { limit: 'ms cut from the question clip\'s start' }),
    field('timing/answer_cut_ms', 'time', e.answer_cut_ms ?? 0, SOUND, 'timing', (rr, v) => putEdit(rr, (x) => { const n = asNumber(v); if (n === null) return 'ms'; x.answer_cut_ms = n; return null; }), { limit: 'ms cut from the answer clip\'s end' }),
  ];
  if (e.music) out.push(field('sound/music_db', 'number', e.music.db, SOUND, 'sound', (rr, v) => putEdit(rr, (x) => { const n = asNumber(v); if (n === null || n < -60 || n > 12) return 'decibels from -60 to 12'; x.music = { ...x.music!, db: n }; return null; })));
  (e.sfx ?? []).forEach((s, i) => out.push(field(`sound/sfx/${i}/db`, 'number', s.db, SOUND, 'sound', (rr, v) => putEdit(rr, (x) => { const n = asNumber(v); if (n === null || n < -60 || n > 12) return 'decibels from -60 to 12'; x.sfx![i] = { ...x.sfx![i]!, db: n }; return null; }))));
  return out;
}

function elementsOf(r: SetRecipe): ElementDef[] {
  const c = copyOf(r);
  const e = editOf(r.set.payload);
  const els: ElementDef[] = [
    { id: POST, kind: 'question', label: `The question, its ${c?.options.length ?? 0} options, the answer and the answer line (on both clips)`, fields: copyFields(r) },
    { id: CRITTER, kind: 'critter', label: 'The critter host: where it stands, its look, and its beats on each clip', fields: critterFields(r) },
    { id: SOUND, kind: 'sound', label: `Sound and timing: the show sound${e.music ? `, music ${e.music.id} from ${e.music.start_ms} ms` : ''}${e.sfx?.length ? `, ${e.sfx.length} sound effect(s)` : ''}; clips trimmed by the timing fields`, fields: soundFields(r) },
  ];
  for (const f of r.frames) els.push({ id: f.id, kind: f.role, label: `Frame ${f.seq}: the ${f.role} clip (${f.role === 'question' ? 10 : 5} s)${overlayOf(f.copy) ? ', with a custom design layer' : ''}`, fields: [] });
  return els;
}

/** Hard: what the trivia renderer refuses to draw. Soft: the series' house rules. */
export function triviaCopyChecks(c: TriviaCopy): CheckResult {
  const out: CheckResult = { hard: [], soft: [] };
  const texts: Array<[string, string, number]> = [['the question', c.question, LIMITS.question], ['the answer line', c.answerLine, LIMITS.answerLine], ...c.options.map((o): [string, string, number] => [`option ${o.letter}`, o.text, LIMITS.option])];
  for (const [where, t, max] of texts) {
    if (!t?.trim()) out.hard.push(`${where} is empty`);
    else {
      if (t.includes('!') || EMOJI.test(t)) out.hard.push(`${where} has "!" or an emoji, which the trivia renderer refuses to draw`);
      if (t.length > max) out.soft.push({ rule: `at most ${max} characters`, where });
    }
  }
  if (c.options.length < 2 || c.options.length > 4) out.hard.push(`${c.options.length} options: the renderer lays out two to four`);
  else if (c.options.length !== OPTION_COUNT) out.soft.push({ rule: `${OPTION_COUNT} options`, where: 'the question' });
  c.options.forEach((o, i) => { if (o.letter !== LETTERS[i]) out.hard.push(`option ${i + 1} is lettered ${o.letter}, not ${LETTERS[i]}`); });
  if (!c.options.some((o) => o.letter === c.correct)) out.hard.push(`the answer ${c.correct} is not an option`);
  if (c.opponent && !c.options.some((o) => o.letter === c.opponent!.picked)) out.hard.push(`the opponent's pick ${c.opponent.picked} is not an option`);
  if (c.critter) out.hard.push(...critterProblems(c.critter, { question: 10, answer: 5 }, Boolean(c.opponent)).map((p) => `critter: ${p}`));
  return out;
}

const GUIDE = {
  steps: [
    '"Are you smarter than AI?" (AI Trivia) is an Instagram Story set of one multiple-choice question about AI, drawn as two video frames: the question clip (10 s: a countdown ring and digits, the 3-2-1 beeps) and the answer clip (5 s: a drumroll, the hit where the correct option lights green and confetti bursts, the answer line, applause).',
    'The daily writer fills a pool of questions; the build takes the best open one, runs the trivia check (web search: the marked answer is the one true answer, the answer line holds, and it repeats no earlier question), asks an opponent model to answer it once, and directs the critter host (what it wears and holds, its moods).',
    'The renderer draws both clips from the question\'s copy at one fitted size, so the question, the options and the sign sit on the same pixels in both; the answer clip opens on the question clip\'s last frame (the seam). One fixed show sound runs across both clips.',
    'A revision re-renders both clips with that renderer, then mixes any music bed and sound effects, trims, and lays any custom design layer over its span. Times are on the show\'s one clock: 0 to 10,000 ms is the question clip, 10,000 to 15,000 ms the answer clip.',
  ].join('\n'),
  design: [
    'Black slide, a lit marquee sign with chasing bulbs, white option pills with black letter badges, the correct pill turning brand green, orange and green as the only accents; Pragmatica Extended for the sign and question, Roboto for options and the answer line.',
    'Safe zones: nothing to read in the top 250 px or the bottom 340 px. The critter stands on the sign\'s edge; the opponent\'s label owns the room\'s left.',
    'A custom design layer keeps to these colors and fonts, never covers the question, the options or the answer line, and stays clear of the critter.',
  ].join('\n'),
  rules: [
    'Never bends: the trivia check passes on any change to the question, an option, the answer or the answer line; the opponent\'s pick is what that model answered.',
    'The renderer refuses "!" and emoji, two to four options only, the answer and the opponent\'s pick must be options, and the critter\'s beats must sit inside their clip.',
    'House rules an edit may set aside: three options; the question at most 110 characters, an option 32, the answer line 120; the fixed show sound alone.',
    'The question clip keeps at least its last 3 s and the answer clip at least 1.5 s, so the countdown and the reveal survive a trim.',
  ].join('\n'),
  fields: [
    'question, options/<i>/text, correct, answer_line, opponent/label: the question\'s copy, shown on both clips.',
    'critter/spot, critter/body, critter/head, critter/hand, critter/<question|answer>/<i>/<mood|motion|state|lookAt|point>: the host. time moves a beat (what: critter/<clip>/<i>), adds one (place) or drops one (remove).',
    'sound/show_db, sound/music_db, sound/sfx/<i>/db: levels. score music picks a bed from the sound library (browse music), score sfx places an effect at target.at_ms, score mix sets a level (target path sound/show, sound/music or sound/sfx/<i>). time moves music or sfx/<i> on the show clock.',
    'timing/question_start_ms and timing/answer_cut_ms trim the clips (time remove on what question or answer does the same).',
    'design lays a custom layer on one clip; time place on what design/<frame> sets its span.',
  ].join('\n'),
};

export function createAiTriviaKit(deps: StoriesKitDeps): RevisionKit {
  async function soundFor(pick: string | undefined, query: string | undefined, musicOnly: boolean) {
    const lib = await deps.soundLibrary();
    const q = (pick ?? query ?? '').toLowerCase().trim();
    const pool = musicOnly ? lib.filter(isMusic) : lib;
    return pool.find((s) => s.id.toLowerCase() === q) ?? (q ? pool.find((s) => `${s.id} ${s.tags.join(' ')}`.toLowerCase().includes(q)) : undefined);
  }
  const isMusic = (s: { id: string; tags: string[] }) => s.tags.some((t) => /music|jingle|loop/.test(t)) || /music|jingle/.test(s.id);

  /** A sound library list for browse. */
  const library = (music: boolean) => async (_ctx: unknown, query: string | undefined) =>
    (await deps.soundLibrary()).filter((s) => !music || isMusic(s)).filter((s) => !query || `${s.id} ${s.tags.join(' ')}`.toLowerCase().includes(query)).map((s) => ({ id: s.id, tags: s.tags, seconds: s.duration }));

  const adapter: TypeAdapter<SetRecipe> = {
    vertical: 'ai_trivia',
    label: 'AI Trivia',
    stageTags: TRIVIA_STAGE_TAGS,
    guide: GUIDE,
    // Pool questions a swap took are marked used when it is saved and go back to the pool on Undo.
    ...storiesBase(deps, { series: 'ai_trivia', keys: (r) => (Array.isArray(r.set.payload.revision_swaps) ? (r.set.payload.revision_swaps as Array<{ pool?: string }>).map((x) => x.pool).filter((k): k is string => Boolean(k)) : []) }),
    elements: elementsOf,
    field: (r, path) => (path === 'options/count' ? countField(r) : storiesField(r, path)),
    resolveTarget: (r, t) => storiesTarget(adapter, r, t, (id) => ([POST, CRITTER, SOUND].includes(id) ? id : (frameOf(r, id)?.id ?? null))),
    // The trivia writer rewrites the whole question (its options, answer and answer line): write needs no target.
    defaultTarget: (tool) => (tool === 'write' ? { element: POST } : null),
    // AI Trivia shows no photos or clips (and the general finder is for photos).
    without: ['find'],
    notFor: {
      arrange: 'An AI Trivia set is always the question clip then the answer clip; trim them with time, or swap the question with swap_item.',
      find: 'AI Trivia shows no photos or clips.',
      generate: 'AI Trivia shows no photos or clips; the critter and layers come from set and design.',
      voice: 'AI Trivia has no voiceover.',
      browse: 'AI Trivia has no photos or voices.',
    },
    // Questions come only from the pool: no link path.
    rules: { browseLimit: 12, browseMax: 40, itemUnit: 'question', itemsTakeLinks: false },

    estimates: {
      write: () => TRIVIA_WRITE_USD,
      design: () => DESIGN_ESTIMATE_USD,
      swap_item: () => TRIVIA_SWAP_USD,
    },
    // The trivia check (Sonnet with web searches) runs after a write or a set on a question, option or answer.
    factCheckUsd: TRIVIA_CHECK_USD,
    // A swapped question passed the trivia check when it was picked (swap_item says factsChanged: false).
    swapChecksFacts: false,

    pools: {
      async items(ctx, query) {
        const r = ctx.post.recipe as SetRecipe;
        const t = triviaPayload(r);
        const current = t?.q ? poolKeyOf(t.q) : '';
        return (await deps.triviaPool(ctx.q)).filter((p) => poolKeyOf(p.q) !== current && (!query || p.q.question.toLowerCase().includes(query))).map((p) => ({ key: poolKeyOf(p.q), question: p.q.question, score: p.score }));
      },
      music: library(true),
      sfx: library(false),
    },

    engines: {
      async writer(_ctx, i, m) {
        const r = i.recipe;
        const c = copyOf(r);
        if (!c) return notFound('This set has no question frame.');
        const t = await deps.triviaRewrite({ setId: r.set.id, text: textOf(c, triviaPayload(r)?.q?.sources ?? []), brief: i.brief }, m);
        m.check();
        if (!t || !t.question.trim()) return failed('The trivia writer returned no question; nothing was changed.');
        const patch: Patch = [];
        if (t.options.length !== c.options.length) patch.push({ path: 'options/count', value: t.options.length });
        patch.push({ path: 'question', value: t.question }, ...t.options.map((o, k) => ({ path: `options/${k}/text`, value: o.text })), { path: 'correct', value: t.correct }, { path: 'answer_line', value: t.answerLine });
        const soft = triviaCopyChecks({ ...c, question: t.question, options: t.options.map((o) => ({ letter: o.letter, text: o.text })), correct: t.correct, answerLine: t.answerLine }).soft;
        return { patch, ...(soft.length ? { setAside: soft } : {}) };
      },

      designer: storiesDesigner(deps, GUIDE.design, (f) => (f.copy as TriviaCopy).question ?? f.role),

      /** A new question from the pool (the picked one first, then others matching the topic), checked as the build checks it. */
      async remake(ctx, i, m) {
        if (i.url) return bad('AI Trivia takes questions from its own pool only; there is no link path for a question.');
        const r = i.recipe;
        const t0 = triviaPayload(r);
        const current = t0?.q ? poolKeyOf(t0.q) : '';
        const pool = (await deps.triviaPool(ctx.q)).filter((p) => poolKeyOf(p.q) !== current);
        const words = (i.topic ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
        let list = words.length ? pool.filter((p) => words.some((w) => `${p.q.question} ${p.q.answerLine}`.toLowerCase().includes(w))) : pool;
        const first = (i.item as { key?: string } | undefined)?.key;
        if (first) list = [...pool.filter((p) => poolKeyOf(p.q) === first), ...list.filter((p) => poolKeyOf(p.q) !== first)];
        if (!list.length) return notFound(i.topic ? `No open AI Trivia question matches "${i.topic}".` : 'The AI Trivia pool has no other open question.');
        let picked: TriviaPoolPayload | null = null;
        const tried: string[] = [];
        for (const p of list.slice(0, TRIVIA_SWAP_TRIES)) {
          const fc = await deps.triviaCheck(ctx.q, { setId: r.set.id, text: textOf({ ...p.q, critter: undefined } as TriviaCopy, p.q.sources), own: swapOwnOf(p.q) }, m);
          m.check();
          if (fc.verdict === 'pass') {
            picked = p;
            r.set.payload.trivia = { q: p.q, scores: { writer: p.q.writerScore, jev: p.jevScore, score: p.score }, factCheck: fc, ...(p.opponent ? { opponent: p.opponent } : {}) } satisfies TriviaSetPayload;
            break;
          }
          tried.push(`${poolKeyOf(p.q)}: ${fc.problems.join('; ')}`);
        }
        if (!picked) return failed(`No pool question passed the trivia check (${tried.join(' | ')}); nothing was changed.`);
        const p = picked;
        let critter: CritterDirection | undefined;
        try {
          critter = await deps.triviaDirect({ setId: r.set.id, text: textOf(p.q as unknown as TriviaCopy, p.q.sources) }, m);
        } catch (e) {
          if (m.stopped()) throw e;
          critter = copyOf(r)?.critter;
        }
        const why = putShared(r, (c) => {
          c.question = p.q.question;
          c.options = p.q.options.map((o) => ({ ...o }));
          c.correct = p.q.correct;
          c.answerLine = p.q.answerLine;
          if (critter) c.critter = critter;
          if (p.opponent) c.opponent = { label: p.opponent.label, picked: p.opponent.picked };
          else delete c.opponent;
          return null;
        });
        if (why) return failed(why);
        // putShared copied the old question into payload.trivia.q; the swap's own payload stands.
        r.set.payload.trivia = { ...(r.set.payload.trivia as TriviaSetPayload), q: p.q };
        const swaps = Array.isArray(r.set.payload.revision_swaps) ? (r.set.payload.revision_swaps as unknown[]) : [];
        r.set.payload.revision_swaps = [...swaps, { from: current || null, to: poolKeyOf(p.q), pool: poolKeyOf(p.q) }];
        // The swap ran the trivia check itself: the engine's fact check need not run it again.
        return { change: { next: r, summary: `New question from the pool: "${p.q.question}" (passed the trivia check).`, touched: [{ element: POST, what: 'words' }, { element: CRITTER, what: 'look' }], factsChanged: false, data: { key: poolKeyOf(p.q) } } };
      },
    },

    async score(_ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      const touched: Touched[] = [{ element: SOUND, what: 'sound' }];
      const setAside: SetAside[] = [{ rule: 'the fixed show sound alone', where: 'the sound' }];
      if (args.op === 'mix') {
        const db = args.level_db;
        if (typeof db !== 'number') return bad('mix needs level_db.');
        const p = String(args.target?.path ?? 'sound/show');
        const why = putEdit(r, (e) => {
          if (/show|master/.test(p) || p === 'sound') e.show_db = db;
          else if (/music/.test(p)) {
            if (!e.music) return 'there is no music bed; score music picks one';
            e.music.db = db;
          } else {
            const i = Number(/sfx\/(\d+)/.exec(p)?.[1] ?? Number.NaN);
            if (!e.sfx?.[i]) return 'name sound/show, sound/music or sound/sfx/<i>';
            e.sfx[i]!.db = db;
          }
          return null;
        });
        if (why) return bad(why);
        return { next: r, summary: `Set ${p} to ${db} dB.`, touched };
      }
      if (args.op === 'music') {
        if ((args.pick ?? '').toLowerCase() === 'none') {
          const why = putEdit(r, (e) => {
            e.music = null;
            return null;
          });
          if (why) return bad(why);
          return { next: r, summary: 'Took the music bed out; the show sound plays alone.', touched };
        }
        const s = await soundFor(args.pick, args.query, true);
        if (!s) return notFound('No music in the sound library matches; browse music lists it.');
        const why = putEdit(r, (e) => {
          e.music = { id: s.id, file: s.file, start_ms: args.target?.at_ms ?? e.music?.start_ms ?? 0, db: args.level_db ?? e.music?.db ?? -12 };
          return null;
        });
        if (why) return bad(why);
        return { next: r, summary: `Music bed ${s.id} under the show sound.`, touched, setAside };
      }
      const s = await soundFor(args.pick, args.query, false);
      if (!s) return notFound('No sound effect in the library matches; browse sfx lists them.');
      const at = args.target?.at_ms;
      if (typeof at !== 'number') return bad('sfx needs target.at_ms: where on the show clock (0 to 15,000 ms) it plays.');
      const why = putEdit(r, (e) => {
        e.sfx = [...(e.sfx ?? []), { id: s.id, file: s.file, at_ms: at, db: args.level_db ?? 0 }];
        return null;
      });
      if (why) return bad(why);
      return { next: r, summary: `Sound effect ${s.id} at ${at} ms.`, touched, setAside };
    },

    async time(_ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      const what = String(args.what ?? '').trim();
      const at = args.at_ms;
      // Trims: cutting the question clip's start, or the answer clip's end.
      if (what === 'question' || what === 'answer') {
        if (args.op !== 'remove') return bad('The clips are fixed lengths; time remove on question (from 0) or answer (to its end) trims one.');
        // A trim with no time would save NaN: refuse it like the other kits' time tools.
        const cut = what === 'question' ? (args.end_ms ?? at) : at;
        if (typeof cut !== 'number' || !Number.isFinite(cut)) return bad(what === 'question' ? 'Trimming the question clip needs at_ms (or end_ms): where on the show clock it should start.' : 'Trimming the answer clip needs at_ms: where on the show clock it should end.');
        const why = putEdit(r, (e) => {
          if (what === 'question') e.question_start_ms = Math.max(0, Math.round(cut));
          else e.answer_cut_ms = Math.max(0, Math.round(SHOW_MS - cut));
          return null;
        });
        if (why) return bad(why);
        return { next: r, summary: `Trimmed the ${what} clip.`, touched: [{ element: SOUND, what: 'timing' }], setAside: [{ rule: 'the 10 s question and 5 s answer clips', where: `the ${what} clip` }] };
      }
      if (what === 'music' || /^sfx\/\d+$/.test(what)) {
        const why = putEdit(r, (e) => {
          if (what === 'music') {
            if (!e.music) return 'there is no music bed; score music picks one';
            if (args.op === 'remove') e.music = null;
            else e.music.start_ms = at;
            return null;
          }
          const i = Number(what.split('/')[1]);
          if (!e.sfx?.[i]) return `there is no sfx/${i}`;
          if (args.op === 'remove') e.sfx.splice(i, 1);
          else e.sfx[i] = { ...e.sfx[i]!, at_ms: at };
          return null;
        });
        if (why) return bad(why);
        return { next: r, summary: `${args.op} ${what} at ${at} ms.`, touched: [{ element: SOUND, what: 'timing' }] };
      }
      const beat = /^critter\/(question|answer)(?:\/(\d+))?$/.exec(what);
      if (beat) {
        const role = beat[1] as 'question' | 'answer';
        const clipStart = role === 'question' ? 0 : Q_MS;
        const why = putShared(r, (c) => {
          if (!c.critter) return 'this set has no critter direction; set critter/spot first';
          const list = c.critter[role];
          const secs = Math.round(((at - clipStart) / 1000) * 1000) / 1000;
          if (args.op === 'place') list.push({ at: secs });
          else {
            const i = Number(beat[2]);
            if (!list[i]) return `there is no ${role} beat ${beat[2] ?? ''}`;
            if (args.op === 'remove') list.splice(i, 1);
            else list[i] = { ...list[i]!, at: secs };
          }
          list.sort((a, b) => a.at - b.at);
          return null;
        });
        if (why) return bad(why);
        return { next: r, summary: `${args.op} a critter beat on the ${role} clip at ${at} ms.`, touched: [{ element: CRITTER, what: 'timing' }] };
      }
      const ov = /^design\/(.+)$/.exec(what);
      if (ov) {
        const f = frameOf(r, ov[1]);
        const o = f ? overlayOf(f.copy) : undefined;
        if (!f || !o) return notFound(`No frame with a design layer at ${ov[1]}.`);
        const i = r.frames.findIndex((x) => x.id === f.id);
        const next = args.op === 'remove' ? undefined : { ...o, from_ms: at, ...(typeof args.end_ms === 'number' ? { to_ms: args.end_ms } : {}) };
        const copy = { ...f.copy } as Record<string, unknown>;
        if (next) copy.overlay = next;
        else delete copy.overlay;
        r.frames[i] = { ...f, copy: copy as unknown as FrameRec['copy'] };
        return { next: r, summary: `${args.op === 'remove' ? 'Removed' : 'Placed'} frame ${f.seq}'s design layer.`, touched: [{ element: f.id, what: 'timing' }] };
      }
      return bad('time works on: question, answer (trims), music, sfx/<i>, critter/<question|answer>/<i>, design/<frame>.');
    },

    async factCheck(ctx) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      const out: CheckResult = { hard: [], soft: [] };
      const c = r ? copyOf(r) : null;
      if (!r || !c) return out;
      const m = metered(ctx.meter);
      // Words a hand-edited slide adds to the template's and the copy's go through the same check, as part of the answer line.
      const added = (await Promise.all(r.frames.map((f) => slideAdds(f)))).filter(Boolean).join(' ');
      const text = textOf(c, triviaPayload(r)?.q?.sources ?? []);
      if (added) text.answerLine = `${text.answerLine} ${added}`;
      try {
        const fc = await deps.triviaCheck(ctx.q, { setId: r.set.id, text, own: ownOf(r) }, m);
        if (fc.verdict !== 'pass') out.hard.push(...fc.problems.map((p) => `trivia check: ${p}`));
      } catch (e) {
        if (m.stopped()) throw e;
        out.hard.push(`the trivia check could not run (${errText(e)})`);
      }
      const rec = triviaPayload(r)?.opponent;
      if (c.opponent && rec && c.opponent.picked !== rec.picked) out.hard.push(`the opponent shows ${c.opponent.picked}, but it answered ${rec.picked}`);
      return out;
    },

    async typeChecks(ctx) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      if (!r) return { hard: [], soft: [] };
      const c = copyOf(r);
      if (!c) return { hard: ['this set has no question frame'], soft: [] };
      const out = triviaCopyChecks(c);
      const roles = r.frames.map((f) => f.role).join(',');
      if (roles !== 'question,answer') out.hard.push(`the frames are ${roles}, not the question clip then the answer clip`);
      for (const f of r.frames) {
        const fc = f.copy as TriviaCopy;
        if (fc.question !== c.question || fc.correct !== c.correct || fc.answerLine !== c.answerLine || JSON.stringify(fc.options) !== JSON.stringify(c.options)) out.hard.push(`frame ${f.seq}'s copy differs from the question's; both clips carry the same question`);
      }
      out.hard.push(...editProblems(editOf(r.set.payload)));
      const seam = r.set.payload.hand_edit_seam;
      if (typeof seam === 'string' && seam) out.soft.push({ rule: 'the answer clip opens on the question clip\'s last frame (the seam)', where: 'a hand-edited clip' });
      // The trivia check reads the copy fields, so a hand-edited slide must still show every word of them.
      for (const f of r.frames) {
        const html = handEditedHtml(f.copy);
        if (!html) continue;
        const shown = norm(htmlText(html));
        const fc = f.copy as TriviaCopy;
        const missing = [fc.question, ...fc.options.map((o) => o.text), ...(f.role === 'answer' ? [fc.answerLine] : [])].filter((t) => !shown.includes(norm(t)));
        if (missing.length) out.hard.push(`frame ${f.seq}'s own HTML does not show ${missing.map((t) => `"${t}"`).join(', ')}: the trivia check ran on those words, so change them in the copy and keep them on the slide.`);
      }
      return out;
    },

    async render(ctx, _touched) {
      // G4: the single-post rebuild. Both clips always redraw together (the fit and the seam span both).
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      if (!r) throw new Error('This Story set could not be found.');
      const frames = r.frames.map((f) => ({ series: r.set.series, style: r.set.style, backdrop: f.backdrop, index: f.seq, total: r.frames.length, data: f.copy }));
      const { clips, seamNote } = await deps.renderTrivia(frames);
      const edit = editOf(r.set.payload);
      const next = clone(r);
      // A hand-edited clip whose seam did not match is a soft note (typeChecks); a clean render clears it.
      if (seamNote) next.set.payload.hand_edit_seam = seamNote;
      else delete next.set.payload.hand_edit_seam;
      const id = deps.newId();
      const images: string[] = [];
      for (const [i, f] of next.frames.entries()) {
        const role = f.role as 'question' | 'answer';
        const clip = clips.find((c) => c.role === role);
        if (!clip) throw new Error(`the renderer returned no ${role} clip`);
        const o = overlayOf(f.copy);
        const job = { role, edit, overlay: o ?? null };
        let mp4 = clip.mp4;
        let poster = clip.poster;
        if (needsPass(job)) {
          const inputs: Record<string, Buffer> = { clip: mp4 };
          if (o?.html) inputs.overlay = await deps.htmlToPng(o.html);
          if (edit.music) inputs.music = await deps.readSound(edit.music.file);
          for (const [k, s] of (edit.sfx ?? []).entries()) inputs[`sfx${k}`] = await deps.readSound(s.file);
          mp4 = await deps.ffmpeg((x) => clipArgs(job, x), inputs, 'out.mp4');
          poster = await deps.ffmpeg((x) => posterArgs(role, edit, x), { in: mp4 }, 'poster.jpg');
        }
        const vkey = revKey(r.set.id, f, 'mp4', id);
        const pkey = revKey(r.set.id, f, 'jpg', id);
        await deps.upload(vkey, mp4, 'video/mp4');
        await deps.upload(pkey, poster, 'image/jpeg');
        next.frames[i] = { ...f, storage_path: vkey, poster_path: pkey, media: 'video', jpeg_bytes: poster.length, media_bytes: mp4.length };
        images.push(pkey);
      }
      await saveRender(ctx.q, r, next);
      return { files: next.frames.flatMap((f) => [f.storage_path, f.poster_path]).filter((p): p is string => Boolean(p)), images: await signAll(deps, images) };
    },
  };
  // A clip's slide can be drawn from its own HTML (edit_html); the clip build writes it in place of the template's markup.
  return withHtml(createKit(adapter), triviaHtmlStore(adapterElementOf(adapter)), (i, m) => deps.designHtml(i, m), `${TRIVIA_HTML_DESIGN_SYSTEM}\n${GUIDE.design}`, DESIGN_ESTIMATE_USD);
}

export const aiTriviaKit: RevisionKit = createAiTriviaKit(liveStoriesKitDeps);
