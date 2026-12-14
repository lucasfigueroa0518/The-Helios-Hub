/**
 * The Real or AI? kit (vertical `real_or_ai`). Contract: CONTRACT.md §4.
 *
 * A set is two rounds, each a question frame (the image alone) and a reveal frame (the same image, its truth, the
 * payoff and the proof). Each round's truth is a fair coin draw made before its image is picked (the 50/50 rule), and
 * the image carries that truth in its provenance, so a round's truth never changes without its image: a new image of
 * the same drawn truth comes from swap_item, and a new round draws its truth fresh. The words around the image (the
 * effort line, the proof, the call to action), the crop and the backdrop change freely; a custom design (the frame's
 * whole HTML, redrawn) goes on any frame. Render (G4) redraws only the frames a change touched, with the series' own
 * renderer, under new keys.
 */
import { randomUUID } from 'node:crypto';

import type { Query } from '@/lib/social/store/pg';
import { roaPoolKey, ROA_ROUNDS, type RoaPoolPayload, type RoaQuestionData, type RoaRevealData, type RoaRound, type RoaSetPayload, type Truth } from '@/lib/stories/roa/types';
import { candidateProblems, lineProblems, promptProblems, proofOf, proofProblems, provenanceTruth } from '@/lib/stories/roa/validate';
import { revealCopy } from '@/lib/stories/build/real-or-ai';
import { ROA_IMAGE_WORST_USD } from '@/lib/seed/one-box/workers/roa';
import type { FrameData } from '@/lib/stories/render/types';

import type { CheckResult, RevisionKit, SetAside, Target, ToolResult, Touched } from '../kit';
import { htmlText } from '../toolbox/engines/designer';
import { adapterElementOf, bad, createKit, failed, findField, isResult, notFound, withHtml, type Change, type TypeAdapter } from '../toolbox';

import { DESIGN_ESTIMATE_USD, idsToRedraw, redrawStills, saveRender, signAll, storiesBase, storiesDesigner, storiesField, storiesTarget } from './stories/common';
import type { StoriesKitDeps } from './stories/deps';
import { designedFrameField, htmlAdds, STORIES_HTML_DESIGN_SYSTEM, storiesHtmlStore } from './stories/html-store';
import { liveStoriesKitDeps } from './stories/live';
import { asFocus, asText, clone, field, frameOf, handEditedHtml, lockSent, overlayOf, readRecipe, renumber, setIdOf, syncPhoto, type ElementDef, type FieldDef, type FrameRec, type SetRecipe } from './stories/recipe';

export const ROA_STAGE_TAGS = ['pick', 'reveal', 'render'] as const;
/** One reveal line from the writer (Sonnet, image in, cached instructions). */
export const ROA_WRITE_USD = 0.04;
/** A swap reads the pool and signs one image: no model. */
export const ROA_SWAP_USD = 0;
/**
 * A swap whose pool has no open image of the round's truth makes one (deps.roaMake, the daily run's own spec path). Real:
 * the photo finder is free (photo bank, Commons, NASA); intake writes its reveal (one reveal-writer call, ROA_WRITE_USD).
 * The Jev screens are near-free and not priced.
 */
export const ROA_MAKE_REAL_USD = ROA_WRITE_USD;
/**
 * AI: one image at the most a Real or AI? image has measured (ROA_IMAGE_WORST_USD, the one-box seed's figure) plus its
 * reveal. A second image is made only when the screen fails the first (daily.ts AI_ATTEMPTS); the meter records what is
 * really spent.
 */
export const ROA_MAKE_AI_USD = Math.round((ROA_IMAGE_WORST_USD + ROA_WRITE_USD) * 100) / 100;
const BACKDROPS = ['black', 'cream', 'orange', 'green'];
/** Raw copy keys set may not write: the round's truth, its number and its image follow the image's provenance. */
const LOCKED = /^(truth|round|role|photo\/src|photo)(\/|$)/;
const LOCKED_WHY = 'a round\'s truth, number and image follow the image\'s provenance (the 50/50 draw); swap_item gives the round a new image of the same truth';

type Round = { n: number; question?: FrameRec; reveal?: FrameRec };

export const roaOf = (r: SetRecipe): RoaSetPayload => (r.set.payload.roa && typeof r.set.payload.roa === 'object' ? (r.set.payload.roa as RoaSetPayload) : { rounds: [] });
const roundOf = (f: FrameRec) => Number((f.copy as { round?: number }).round ?? 0);
const revealData = (f: FrameRec) => f.copy as RoaRevealData;

/** The set's rounds in frame order. */
export function roundsOf(r: SetRecipe): Round[] {
  const out: Round[] = [];
  for (const f of r.frames) {
    const n = roundOf(f);
    let row = out.find((x) => x.n === n);
    if (!row) out.push((row = { n }));
    if (f.role === 'roa_question') row.question = f;
    if (f.role === 'roa_reveal') row.reveal = f;
  }
  return out;
}

function replaceCopy(r: SetRecipe, f: FrameRec, copy: FrameData): void {
  const i = r.frames.findIndex((x) => x.id === f.id);
  r.frames[i] = syncPhoto({ ...r.frames[i]!, copy });
}

/** A hand-edited frame keeps its HTML through a new image: the image is its placeholder, the words around it stay (roaFacts checks the proof is still on it). */
function handEditOf(f: FrameRec): { html?: string; handEdited?: true } {
  const html = handEditedHtml(f.copy);
  return html ? { html, handEdited: true } : {};
}

/** The call to action rides on the set's last reveal only; after a structure change it moves there. */
function placeCta(r: SetRecipe): void {
  const reveals = r.frames.filter((f) => f.role === 'roa_reveal');
  const cta = reveals.map((f) => revealData(f).cta).find(Boolean);
  if (!cta) return;
  reveals.forEach((f, i) => {
    const d = { ...revealData(f) };
    if (i === reveals.length - 1) d.cta = cta;
    else delete d.cta;
    replaceCopy(r, f, d as FrameData);
  });
}

/** Round numbers follow frame order: question and reveal of the k-th round carry round k (the renderer reads it). */
function renumberRounds(r: SetRecipe): void {
  r.frames = renumber(r.frames);
  let k = 0;
  for (const f of r.frames) {
    if (f.role === 'roa_question') k++;
    const d = { ...(f.copy as RoaQuestionData | RoaRevealData), round: k as 1 | 2 };
    replaceCopy(r, f, d as FrameData);
  }
}

function fieldsOfRound(r: SetRecipe, rd: Round): FieldDef[] {
  const out: FieldDef[] = [];
  const q = rd.question;
  const v = rd.reveal;
  const both = [q, v].filter((x): x is FrameRec => Boolean(x));
  const p = `round ${rd.n}`;
  const photo = (q ?? v)?.copy as RoaQuestionData | undefined;
  if (photo?.photo) {
    out.push(field(`${p}/photo/focus`, 'enum', photo.photo.focus ?? 'center', (q ?? v)!.id, 'media', (rr, val) => {
      const focus = asFocus(val);
      if (!focus) return 'a crop name (center, top, bottom, left, right) or {x, y} from 0 to 1';
      for (const f of both) {
        const cur = rr.frames.find((x) => x.id === f.id)!;
        const d = clone(cur.copy) as RoaQuestionData;
        d.photo = { ...d.photo, focus };
        replaceCopy(rr, cur, d as unknown as FrameData);
      }
      return null;
    }, { options: ['center', 'top', 'bottom', 'left', 'right'] }));
  }
  for (const f of both) {
    out.push(field(`frames/${f.seq}/backdrop`, 'enum', f.backdrop, f.id, 'look', (rr, val) => {
      const s = asText(val);
      if (!s || !BACKDROPS.includes(s)) return BACKDROPS.join(', ');
      const i = rr.frames.findIndex((x) => x.id === f.id);
      rr.frames[i] = { ...rr.frames[i]!, backdrop: s as FrameRec['backdrop'] };
      return null;
    }, { options: BACKDROPS }));
  }
  if (v) {
    const d = revealData(v);
    const words = (key: 'line' | 'proof' | 'prompt' | 'cta', value: string | undefined, facts: boolean, limit: string) =>
      field(`${p}/${key}`, 'text', value ?? '', v.id, 'words', (rr, val) => {
        const s = asText(val);
        const cur = rr.frames.find((x) => x.id === v.id)!;
        const next = { ...revealData(cur) } as Record<string, unknown>;
        if (!s) {
          if (key === 'proof') return 'the proof is never empty';
          delete next[key];
        } else next[key] = s;
        if (key === 'line' && s) next.payoff = 'effort';
        replaceCopy(rr, cur, next as unknown as FrameData);
        return null;
      }, { ...(facts ? { facts: true } : {}), limit });
    out.push(
      words('line', d.line, true, `the effort line: at most 10 words, 70 characters; setting it makes the payoff the effort line. ${GAME_ONLY}`),
      words('proof', d.proof, true, 'at most 60 characters; names where the image came from'),
    );
    if (d.payoff === 'prompt' || d.prompt) out.push(words('prompt', d.prompt, true, `the prompt that made the image, at most 25 words. ${GAME_ONLY}`));
    out.push(words('cta', d.cta, false, 'the call to action; only the last reveal shows one'));
    out.push(field(`${p}/payoff`, 'enum', d.payoff, v.id, 'words', (rr, val) => {
      const s = asText(val) as RoaRevealData['payoff'] | null;
      const cur = rr.frames.find((x) => x.id === v.id)!;
      const dd = revealData(cur);
      if (s === 'effort' && !dd.line) return 'set round/line first (or write it): the effort payoff shows that line';
      if (s === 'prompt' && !dd.prompt) return 'this image has no prompt to show';
      if ((s === 'camera' || s === 'origin') && !dd.receipt) return 'this reveal has no card; set frames/<n>/copy/receipt first';
      if (!s || !['effort', 'prompt', 'camera', 'origin'].includes(s)) return 'effort, prompt, camera or origin';
      replaceCopy(rr, cur, { ...dd, payoff: s } as FrameData);
      return null;
    }, { options: ['effort', 'prompt', 'camera', 'origin'], limit: GAME_ONLY }));
  }
  return lockSent(out, q, v);
}

/**
 * The Story's reveal draws only the verdict and the proof (lib/stories/roa/render/RoaSlide.tsx, Lucas 2026-12-01):
 * the payoff, effort line and prompt show only in the web game's reveal. Said on each field, so a request about
 * text on the Story's reveal is never answered by changing text no one sees there (live 2026-12-13).
 */
const GAME_ONLY = 'Not drawn on the Story (its reveal shows only the verdict and the proof); only the web game’s reveal shows it.';

function elementsOf(r: SetRecipe): ElementDef[] {
  const els: ElementDef[] = [];
  for (const rd of roundsOf(r)) {
    const fields = fieldsOfRound(r, rd);
    const truth = rd.reveal ? revealData(rd.reveal).truth : '?';
    for (const f of [rd.question, rd.reveal]) {
      if (!f) continue;
      const own = fields.filter((d) => d.element === f.id);
      els.push({ id: f.id, kind: f.role, label: `Frame ${f.seq}: round ${rd.n} ${f.role === 'roa_question' ? 'question (the image alone)' : `reveal (${truth}; on the Story: the verdict and the proof only)`}${overlayOf(f.copy) ? ', with a custom design layer' : ''}`, fields: own });
    }
  }
  return els;
}

/** The 50/50 rule and its image: hard. What the template draws well: soft. */
export function roaChecks(r: SetRecipe): CheckResult {
  const out: CheckResult = { hard: [], soft: [] };
  const drawn = roaOf(r).rounds;
  const rounds = roundsOf(r);
  if (!rounds.length) out.hard.push('the set has no rounds');
  if (rounds.length !== drawn.length) out.hard.push(`the set shows ${rounds.length} round(s) but drew ${drawn.length}`);
  rounds.forEach((rd, i) => {
    const at = `round ${rd.n}`;
    if (rd.n !== i + 1) out.hard.push(`${at} is out of order`);
    if (!rd.question || !rd.reveal) return void out.hard.push(`${at} needs a question frame and a reveal frame`);
    if (r.frames.indexOf(rd.question) > r.frames.indexOf(rd.reveal)) out.hard.push(`${at}'s reveal comes before its question`);
    const q = rd.question.copy as RoaQuestionData;
    const v = revealData(rd.reveal);
    if (q.photo?.src !== v.photo?.src) out.hard.push(`${at}'s question and reveal show different images`);
    const d = drawn[i];
    if (!d) return;
    if (v.truth !== d.truth) out.hard.push(`${at}'s reveal says ${v.truth}, but its drawn truth is ${d.truth} (50/50 never bends)`);
    if (provenanceTruth(d.provenance) !== d.truth) out.hard.push(`${at}'s image is ${provenanceTruth(d.provenance)} by its provenance, not ${d.truth}`);
    for (const p of proofProblems(v.proof)) (p.endsWith('empty') ? out.hard : null)?.push(`${at}: ${p}`);
    if (v.payoff === 'effort') for (const p of lineProblems(v.line)) out.soft.push({ rule: p, where: at });
    if (v.payoff === 'prompt') for (const p of promptProblems(v.prompt)) out.soft.push({ rule: p, where: at });
    for (const p of proofProblems(v.proof)) if (!p.endsWith('empty')) out.soft.push({ rule: p, where: at });
    if (v.cta && i !== rounds.length - 1) out.soft.push({ rule: 'the call to action only on the last reveal', where: at });
  });
  if (rounds.length !== ROA_ROUNDS) out.soft.push({ rule: `${ROA_ROUNDS} rounds`, where: 'the set' });
  return out;
}

const flat = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** The words on a reveal that state a fact about the image: they must agree with its provenance. */
export function roaFacts(r: SetRecipe): string[] {
  const out: string[] = [];
  const drawn = roaOf(r).rounds;
  roundsOf(r).forEach((rd, i) => {
    const d = drawn[i];
    if (!d || !rd.reveal) return;
    const v = revealData(rd.reveal);
    const at = `round ${rd.n}`;
    const p = d.provenance;
    // A hand-edited reveal draws from its own HTML, so the proof the checks read must be the one it shows.
    const own = handEditedHtml(rd.reveal.copy);
    if (own && v.proof && !flat(htmlText(own)).includes(flat(v.proof))) out.push(`${at}: its own HTML does not show the proof "${v.proof}", so what it shows is not checked against where the image came from`);
    if (v.proof && v.proof !== proofOf(p)) {
      const names = (p.kind === 'generated' ? [p.model] : p.kind === 'dataset' ? [p.dataset, p.model] : p.kind === 'viral' ? [p.model, 'viral'] : [p.credit.replace(/\s*\/\s*(Wikimedia Commons|NASA)$/i, ''), p.place, p.year])
        .filter((x): x is string => Boolean(x && x.trim()))
        .map((x) => x.toLowerCase());
      const proof = v.proof.toLowerCase();
      if (names.length && !names.some((n) => proof.includes(n) || n.split(/\s+/).some((w) => w.length > 3 && proof.includes(w)))) out.push(`${at}: the proof "${v.proof}" names none of where the image came from (${proofOf(p)})`);
    }
    if (v.payoff === 'prompt') {
      if (p.kind !== 'generated') out.push(`${at}: the image was not made from a prompt of ours, so the reveal can't show one`);
      else if ((v.prompt ?? '').trim() !== p.prompt.trim()) out.push(`${at}: the prompt shown is not the prompt that made the image`);
    }
  });
  return out;
}

const GUIDE = {
  steps: [
    'Real or AI? is an Instagram Story game of two rounds. Each round shows an image alone (the question), then the same image again with the answer, real or AI, and the payoff (the reveal).',
    'Before any image is chosen, each round\'s truth is drawn with a fair coin, so a viewer can never learn a pattern; then the hardest open image of that truth from the pool fills the round, one subject per set.',
    'The payoff is the prompt that made an AI image we generated, an effort line (what the shot took, or would have taken), or a small card built from the image\'s provenance (the camera for a real photo, the origin for an AI image). The proof line names where the image came from. The last reveal may carry the call to action for the web game.',
    'The renderer draws each frame from its copy; the crop keeps the subject clear of the text.',
  ].join('\n'),
  design: [
    'Black frames, the image full bleed under a soft dim, the answer in Pragmatica Extended, the payoff and proof in Roboto, orange and green the only accents.',
    'Safe zones: nothing to read in the top 250 px or the bottom 340 px; text keeps off the image\'s subject.',
    'A custom design never covers the subject of the image, and on a question frame never hints at the answer.',
  ].join('\n'),
  rules: [
    'Never bends: each round\'s truth is the drawn one and its image\'s provenance agrees; question and reveal of a round show the same image; the proof and any prompt shown agree with the provenance.',
    'House rules an edit may set aside: two rounds; the effort line at most 10 words and 70 characters; the proof at most 60 characters; a prompt at most 25 words; the call to action only on the last reveal.',
  ].join('\n'),
  fields: [
    'round <n>/photo/focus: the crop of the round\'s image, on both its frames.',
    'round <n>/line, round <n>/proof, round <n>/prompt, round <n>/cta, round <n>/payoff: the reveal\'s words. write on a round asks the reveal writer for a new effort line.',
    'frames/<n>/backdrop, and frames/<n>/copy/<key> for anything else stored (receipt/head, receipt/rows). A round\'s truth, number and image are not set: swap_item gives a round a new image of its drawn truth.',
    'arrange works on rounds: move, remove, duplicate is refused (one image per round), add draws a new truth and fills it from the pool.',
  ].join('\n'),
};

/** What the designer reads for a round frame's HTML (edit_html, and design, which redraws the whole frame). */
const HTML_DESIGN_SYSTEM = `${STORIES_HTML_DESIGN_SYSTEM}\nThe round's image is {{image}}: keep it, shown as the guide says; never change what it shows.\n${GUIDE.design}`;

/** The round a target names (any of its frames, or "round <n>"), or why a tool can't work on it. */
function targetRound(r: SetRecipe, target: Target | undefined, tool: string): Round | ToolResult {
  const f = frameOf(r, target);
  const rd = f ? roundsOf(r).find((x) => x.n === roundOf(f)) : undefined;
  if (!rd || !rd.question || !rd.reveal) return notFound(`${tool} needs a round as its target ("round <n>", a frame number or a frame id).`);
  if ([rd.question, rd.reveal].some((x) => x.ig_container_id || x.ig_media_id)) return failed(`Round ${rd.n} has already gone to Instagram.`);
  return rd;
}

const roundRec = (p: RoaPoolPayload): RoaRound => ({ key: roaPoolKey(p.c.imageKey), truth: p.c.truth, difficulty: p.screen.difficulty, provenance: p.c.provenance });

function noteSwap(r: SetRecipe, from: string | null, to: string): void {
  const swaps = Array.isArray(r.set.payload.revision_swaps) ? (r.set.payload.revision_swaps as unknown[]) : [];
  r.set.payload.revision_swaps = [...swaps, { from, to, pool: to }];
}

export function createRealOrAiKit(deps: StoriesKitDeps): RevisionKit {
  /** Per set, per round: whether the pool had an open image of the round's truth when the post was last loaded. */
  const openAt = new Map<string, boolean[]>();
  const base = storiesBase(deps, { series: 'real_or_ai', keys: (x) => roaOf(x).rounds.map((k) => k.key).filter(Boolean) });

  /** The best open pool image of this truth for this set: passes the build's checks, not on the set, a new subject. */
  async function pick(q: Query, r: SetRecipe, truth: Truth, except: number, topic?: string): Promise<RoaPoolPayload | null> {
    const { pool, used } = await deps.roaPool(q, r.set.id);
    const onSet = new Set(roaOf(r).rounds.map((x) => x.key));
    const others = roaOf(r).rounds.filter((_, i) => i !== except);
    const subjects = new Set(
      others.map((x) => pool.find((p) => roaPoolKey(p.c.imageKey) === x.key)?.c.subject).filter(Boolean),
    );
    const words = (topic ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const list = pool
      .filter((p) => p.c.truth === truth && !p.gameOnly && !onSet.has(roaPoolKey(p.c.imageKey)))
      .filter((p) => !candidateProblems(p.c, { used }).length)
      .filter((p) => !subjects.has(p.c.subject) || others.some((x) => x.key === roaPoolKey(p.c.twinOf ?? '')))
      .filter((p) => !words.length || words.some((w) => `${p.c.subject} ${p.c.trap} ${p.reveal}`.toLowerCase().includes(w)))
      .sort((a, b) => b.screen.difficulty - a.screen.difficulty || a.c.imageKey.localeCompare(b.c.imageKey));
    return list[0] ?? null;
  }

  /** Fill a round's two frames from a pool image (question: the image alone; reveal: its truth, payoff and proof). */
  async function fill(r: SetRecipe, q: FrameRec, v: FrameRec, n: number, p: RoaPoolPayload): Promise<void> {
    const { photo, subject } = await deps.roaPhoto(p);
    const sub = subject ? { subject } : {};
    const keepCta = revealData(v).cta;
    replaceCopy(r, q, { role: 'roa_question', round: n as 1 | 2, photo, ...sub, ...handEditOf(q) } as FrameData);
    replaceCopy(r, v, { ...revealCopy(p, n as 1 | 2, photo), ...sub, ...(keepCta ? { cta: keepCta } : {}), ...handEditOf(v) } as FrameData);
  }

  const adapter: TypeAdapter<SetRecipe> = {
    vertical: 'real_or_ai',
    label: 'Real or AI?',
    stageTags: ROA_STAGE_TAGS,
    guide: GUIDE,
    // Pool images a swap or a new round took are marked used when it is saved and go back to the pool on Undo.
    ...base,
    // The load notes, per round, whether the pool can serve a swap, so swap_item's estimate knows when it will make one.
    async load(q, refs) {
      const got = await base.load(q, refs);
      if (got && deps.roaMake) {
        const r = got.recipe;
        try {
          const rounds = roaOf(r).rounds;
          const open: boolean[] = [];
          for (const [i, x] of rounds.entries()) open.push(Boolean(await pick(q, r, x.truth, i)));
          openAt.set(r.set.id, open);
        } catch {
          openAt.delete(r.set.id);
        }
      }
      return got;
    },
    elements: elementsOf,
    field: (r, path) => designedFrameField(r, path, '{{image}}') ?? storiesField(r, path, (keys) => (LOCKED.test(keys.join('/')) ? LOCKED_WHY : null)),
    resolveTarget(r, t) {
      const got = storiesTarget(adapter, r, t);
      if (!got || (got.path && findField(adapter, r, got.path))) return got;
      // "round <n>" (or a round's question frame): the round's words live on its reveal, so write names its line.
      const f = r.frames.find((x) => x.id === got.element);
      return f?.role === 'roa_question' ? { element: f.id, path: `round ${roundOf(f)}/line` } : got;
    },
    // A Real or AI? image must come with its provenance, so it comes from the pool (swap_item), never a finder.
    without: ['find'],
    notFor: {
      time: 'Real or AI? frames are still images; there is no timing.',
      find: 'A Real or AI? image must come with its provenance, so it comes from the pool: swap_item.',
      generate: 'A new image would need its truth drawn first; swap_item takes a pool image of the drawn truth, or makes one of it when the pool has none open.',
      voice: 'Real or AI? has no voiceover.',
      score: 'Real or AI? Stories carry no sound.',
      browse: 'Real or AI? has only its image pool (browse items).',
    },
    // Images come only from the pool, with their provenance: no link path.
    rules: { browseLimit: 12, browseMax: 40, itemUnit: 'image', itemsTakeLinks: false },

    estimates: {
      write: () => ROA_WRITE_USD,
      design: () => DESIGN_ESTIMATE_USD,
      // Free from the pool; when the pool may have no open image of the round's truth (or a topic narrows it, or the
      // pool was not read), the price of making one: the worst case, priced honestly.
      swap_item: (args, post) => {
        const r = post.recipe as SetRecipe;
        if (!deps.roaMake || args.url) return ROA_SWAP_USD;
        const rd = targetRound(r, args.target, 'swap_item');
        const was = isResult(rd) ? undefined : roaOf(r).rounds[rd.n - 1];
        if (!was || isResult(rd)) return ROA_SWAP_USD;
        if (!args.topic && openAt.get(r.set.id)?.[rd.n - 1] === true) return ROA_SWAP_USD;
        return was.truth === 'ai' ? ROA_MAKE_AI_USD : ROA_MAKE_REAL_USD;
      },
    },

    pools: {
      // swap_item picks in the remake (the round's drawn truth, the topic), which makes an image when the pool has none
      // open of that truth: an empty pool is no reason to refuse before it runs.
      pickItem: async () => ({}),
      async items(ctx, query) {
        const r = ctx.post.recipe as SetRecipe;
        const { pool, used } = await deps.roaPool(ctx.q, r.set.id);
        const onSet = new Set(roaOf(r).rounds.map((x) => x.key));
        return pool
          .filter((p) => !p.gameOnly && !onSet.has(roaPoolKey(p.c.imageKey)) && !candidateProblems(p.c, { used }).length)
          .filter((p) => !query || `${p.c.truth} ${p.c.subject} ${p.c.trap}`.toLowerCase().includes(query))
          .map((p) => ({ key: roaPoolKey(p.c.imageKey), truth: p.c.truth, subject: p.c.subject, difficulty: p.screen.difficulty, summary: `${p.c.subject} ${p.c.trap} ${p.reveal}`.trim() }));
      },
    },

    engines: {
      async writer(ctx, i, m) {
        const r = i.recipe;
        const rd = targetRound(r, i.target, 'write');
        if (isResult(rd)) return rd;
        const d = roaOf(r).rounds[rd.n - 1];
        if (!d) return notFound(`Round ${rd.n} has no record of its image.`);
        const { pool } = await deps.roaPool(ctx.q, r.set.id);
        const v = revealData(rd.reveal!);
        const p: RoaPoolPayload = pool.find((x) => roaPoolKey(x.c.imageKey) === d.key) ?? {
          kind: 'roa',
          c: { imageKey: d.key.replace(/^roa:/, ''), truth: d.truth, subject: 'objects' as never, trap: 'too_perfect', provenance: d.provenance, storagePath: `roa/candidates/${d.key.replace(/^roa:/, '')}.jpg` },
          screen: { pass: true, reasons: [], difficulty: d.difficulty },
          reveal: v.line ?? '',
          writtenOn: '',
        };
        const got = await deps.roaLine({ setId: r.set.id, p, brief: i.brief }, m);
        m.check();
        if ('none' in got) return failed(`The reveal writer wrote no effort line (${got.none}); nothing was changed.`);
        const soft = lineProblems(got.line).map((x) => ({ rule: x, where: `round ${rd.n}` }));
        return { patch: [{ path: `round ${rd.n}/line`, value: got.line }], note: `New effort line for round ${rd.n}: "${got.line}".`, ...(soft.length ? { setAside: soft } : {}) };
      },

      designer: storiesDesigner(deps, GUIDE.design, (f) => (f.role === 'roa_reveal' ? [revealData(f).truth, revealData(f).line, revealData(f).proof].filter(Boolean).join(' · ') : 'the question: the image alone'), { main: '{{image}}', designSystem: HTML_DESIGN_SYSTEM }),

      /**
       * A round gets a new pool image of its drawn truth (the 50/50 rule): never a link, never the other truth. When the
       * pool has none open, one of that truth is made the builder's way (deps.roaMake) and pooled first.
       */
      async remake(ctx, i, m) {
        if (i.url) return bad('A Real or AI? image comes from the pool only: its truth must be known from its provenance.');
        const r = i.recipe;
        const rd = targetRound(r, i.target, 'swap_item');
        if (isResult(rd)) return rd;
        const n = rd.n - 1;
        const roa = clone(roaOf(r));
        const was = roa.rounds[n];
        if (!was) return notFound(`Round ${rd.n} has no drawn truth in the set's record.`);
        let p = await pick(ctx.q, r, was.truth, n, i.topic);
        let made: string | null = null;
        const none = `The pool has no open ${was.truth} image that fits${i.topic ? ` "${i.topic}"` : ''}; the round keeps its drawn truth, so only a ${was.truth} image can replace it.`;
        if (!p) {
          if (!deps.roaMake) return notFound(none);
          const got = await deps.roaMake(ctx.q, { setId: r.set.id, truth: was.truth, like: was, ...(i.topic ? { topic: i.topic } : {}) }, m);
          m.check();
          // The made image must carry the drawn truth in its provenance, or it is not used.
          const fits = got.p && got.p.c.truth === was.truth && provenanceTruth(got.p.c.provenance) === was.truth && !got.p.gameOnly;
          if (!fits) {
            const found = got.p ? ` It got one that can't stand in (${got.p.gameOnly ? 'only room for the web game' : `its provenance says ${provenanceTruth(got.p.c.provenance)}`}).` : '';
            return notFound(`${none} It tried to make one: ${got.tried}.${found} Round ${rd.n} is unchanged; try swap_item again with other words as its topic.`);
          }
          p = got.p!;
          made = got.tried;
        }
        await fill(r, rd.question!, rd.reveal!, rd.n, p);
        roa.rounds[n] = roundRec(p);
        r.set.payload.roa = roa;
        noteSwap(r, was.key, roundRec(p).key);
        // The image's provenance is its fact; the code checks (roaFacts) run on render, no paid check is needed.
        const from = made ? `made for it, since the pool had none open (${made}); proof: ${proofOf(p.c.provenance)}` : 'from the pool';
        return { change: { next: r, summary: `Round ${rd.n} has a new ${was.truth} image ${from} (difficulty ${p.screen.difficulty.toFixed(2)}).`, touched: [{ element: rd.question!.id, what: 'media' }, { element: rd.reveal!.id, what: 'media' }], factsChanged: false, data: { key: roundRec(p).key } } };
      },
    },

    async arrange(ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      const touched = (): Touched[] => r.frames.map((f) => ({ element: f.id, what: 'structure' as const }));
      const setAside: SetAside[] = [];
      if (args.op === 'split' || args.op === 'merge' || args.op === 'duplicate' || args.op === 'cover') return bad('A round is one image shown twice: rounds can be moved, removed or added; swap_item changes a round\'s image.');
      const roa = clone(roaOf(r));
      if (args.op === 'add') {
        // A new round draws its truth fresh: the 50/50 rule holds for every round.
        const truth: Truth = deps.rand() < 0.5 ? 'real' : 'ai';
        const n = roundsOf(r).length + 1;
        roa.rounds.push({ key: '', truth, difficulty: 0, provenance: { kind: 'generated', model: '', prompt: '', createdAt: '' } });
        const p = await pick(ctx.q, { ...r, set: { ...r.set, payload: { ...r.set.payload, roa } } }, truth, n - 1);
        if (!p) return notFound(`The coin drew ${truth} for the new round, and the pool has no open ${truth} image that fits.`);
        const blank = (role: 'roa_question' | 'roa_reveal'): FrameRec => ({
          id: randomUUID(), seq: r.frames.length + 1, role, template: null, backdrop: 'black', copy: { role, round: n } as unknown as FrameData,
          photo: null, storage_path: null, jpeg_bytes: null, media: 'image', poster_path: null, media_bytes: null, ig_container_id: null, ig_media_id: null,
        });
        const q = blank('roa_question');
        const v = blank('roa_reveal');
        r.frames = renumber([...r.frames, q, v]);
        await fill(r, r.frames.find((f) => f.id === q.id)!, r.frames.find((f) => f.id === v.id)!, n, p);
        roa.rounds[n - 1] = roundRec(p);
        r.set.payload.roa = roa;
        noteSwap(r, null, roundRec(p).key);
        placeCta(r);
        setAside.push({ rule: `${ROA_ROUNDS} rounds`, where: 'the set' });
        return { next: r, summary: `Added round ${n}: the coin drew ${truth}, filled from the pool.`, touched: touched(), setAside, data: { round: n } };
      }
      const rd = targetRound(r, args.target, args.op);
      if (isResult(rd)) return rd;
      const rounds = roundsOf(r);
      if (args.op === 'remove') {
        if (rounds.length <= 1) return bad('A set keeps at least one round.');
        r.frames = r.frames.filter((f) => f.id !== rd.question!.id && f.id !== rd.reveal!.id);
        roa.rounds.splice(rd.n - 1, 1);
        r.set.payload.roa = roa;
        renumberRounds(r);
        placeCta(r);
        setAside.push({ rule: `${ROA_ROUNDS} rounds`, where: 'the set' });
        return { next: r, summary: `Removed round ${rd.n}.`, touched: touched(), setAside };
      }
      if (args.op === 'move') {
        const to = Math.round(args.to ?? 0);
        if (!(to >= 1 && to <= rounds.length) || to === rd.n) return bad(`move needs to: a round number from 1 to ${rounds.length}, other than ${rd.n}.`);
        const order = rounds.map((x) => x.n);
        order.splice(rd.n - 1, 1);
        order.splice(to - 1, 0, rd.n);
        const byN = new Map(rounds.map((x) => [x.n, x]));
        r.frames = order.flatMap((k) => [byN.get(k)!.question!, byN.get(k)!.reveal!]);
        roa.rounds = order.map((k) => roa.rounds[k - 1]!);
        r.set.payload.roa = roa;
        renumberRounds(r);
        placeCta(r);
        return { next: r, summary: `Moved round ${rd.n} to ${to}.`, touched: touched() };
      }
      return bad(`arrange ${args.op} is not a round operation.`);
    },

    async factCheck(ctx) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      const hard = r ? roaFacts(r) : [];
      // Words a hand edit adds to what the template shows are not words the provenance can vouch for: hard until they are removed.
      if (r) for (const f of r.frames) {
        const added = await htmlAdds(r, f);
        if (added) hard.push(`frame ${f.seq}: its own HTML adds words (${added.slice(0, 120)}) that nothing checks against the image's provenance; take them out or say them in the proof.`);
      }
      return { hard, soft: [] };
    },

    async typeChecks(ctx) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      return r ? roaChecks(r) : ({ hard: [], soft: [] } satisfies CheckResult);
    },

    async render(ctx, touched) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      if (!r) throw new Error('This Story set could not be found.');
      // A touch on one frame of a round's image (a crop, a swap) redraws both frames of that round.
      const ids = idsToRedraw(r, touched);
      for (const rd of roundsOf(r)) {
        const pair = [rd.question?.id, rd.reveal?.id].filter((x): x is string => Boolean(x));
        if (pair.some((id) => touched.some((t) => t.element === id && t.what === 'media'))) for (const id of pair) ids.add(id);
      }
      const { next, images } = await redrawStills(deps, r, ids);
      await saveRender(ctx.q, r, next);
      return { files: next.frames.map((f) => f.storage_path).filter((p): p is string => Boolean(p)), images: await signAll(deps, images) };
    },
  };
  // A round's frame can be drawn from its own HTML; its image is the placeholder {{image}}, so the image stays the one its provenance vouches for and swap_item still swaps it.
  const kit = withHtml(createKit(adapter), storiesHtmlStore({ main: '{{image}}', elementOf: adapterElementOf(adapter) }), (i, m) => deps.designHtml(i, m), HTML_DESIGN_SYSTEM, DESIGN_ESTIMATE_USD);
  // swap_item gives a round a new image of the same drawn truth: the same round, so not a structural change.
  kit.swapKeepsStructure = true;
  return kit;
}

export const realOrAiKit: RevisionKit = createRealOrAiKit(liveStoriesKitDeps);
