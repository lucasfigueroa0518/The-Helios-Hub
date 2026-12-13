/**
 * The makers' prompts (makers-contract.md): writing node, composer, caption and reviewer. Each
 * system prompt is static across a run and goes in the cached prefix; the charter, the words, the
 * assets and the images go in the first user message.
 *
 * Every maker reads the charter as charterText() renders it: never the brief, never the change note.
 */
import { SHORT_COPY_CHECKLIST } from '@/lib/wild-card/copy/short-copy';
import { hookPartsByName, renderHook } from '@/lib/wild-card/ideator/hook';
import { renderFactors } from '@/lib/wild-card/ideator/prompts';

import { EDGE_MARGIN_PX, FRAME_H, FRAME_W, MIN_TEXT_CONTRAST, MIN_TEXT_PX, type Words } from './post-types';
import type { Charter, Element } from './types';
import { writingNodeCard } from './writing';

// ---------- the charter as every maker reads it ----------

export type CharterPart = 'glance' | 'frames' | 'direction' | 'limits' | 'assets' | 'checks';

const bullet = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');

/** Words as a maker reads them: in quotes, unless the words carry their own, which then belong to the text. */
const verbatim = (s: string) => (/^\s*["“][\s\S]*["”]\s*$/.test(s) ? `${s.trim()} (its quotes are part of the text)` : `"${s}"`);

function elementLine(el: Element, words?: Map<string, string>, hook?: { part: string; i: number; n: number }): string {
  const head = `- ${el.name} (${el.kind}; ${el.tags.join(', ')}): ${el.what}`;
  if (el.kind !== 'words') return head;
  if (el.text === 'hook') return `${head}\n  Words: ${hook && hook.n > 1 ? `the hook's part ${hook.i} of ${hook.n}` : 'the hook'}, verbatim: ${verbatim(hook?.part ?? '')}. Room: ${el.room ?? ''}`;
  const written = words?.get(el.name);
  return `${head}\n  Says: ${(el.says ?? '').trim().replace(/\.+$/, '')}. Room: ${el.room ?? ''}${written !== undefined ? `\n  Words: ${verbatim(written)}` : ''}`;
}

/**
 * The charter in plain text, its sections in order. `words` (frame:element → text) shows the
 * written words under each words element, for the composer and the reviewer.
 */
export function charterText(c: Charter, parts: CharterPart[], words?: Words): string {
  const g = c.glance;
  const byFrame = new Map<number, Map<string, string>>();
  for (const s of words?.slots ?? []) {
    if (!byFrame.has(s.frame)) byFrame.set(s.frame, new Map());
    byFrame.get(s.frame)!.set(s.element, s.text);
  }
  const out: string[] = [`# Charter: ${g.title}`];
  if (parts.includes('glance')) {
    out.push(
      '## 1. At a glance',
      `What the post says:\n${g.idea}`,
      ...(g.ourClaim ? [`Our claim: ${g.ourClaim}${g.proof ? `\nThe study behind it: fact ${g.proof}` : ''}`] : []),
      ...(g.cover ? [`What meets the eye first on the cover: ${g.cover}`] : []),
      renderHook(g.hook),
      `Format: ${g.format}`,
      `Borrowed trick: ${g.borrowedTrick}`,
      `Why the inspiring post works:\n${renderFactors(g.factors).join('\n')}`,
      `How this post uses the inspiring post:\n${bullet(g.useOfPost)}`,
      `Borrowed:\n${bullet(g.borrowed)}`,
      `Ours:\n${bullet(g.ours)}`,
      `How we carry each factor:\n${g.carry.length ? g.carry.map((k) => `- factor ${k.factor}: ${k.how}${k.materials.length ? ` (materials: ${k.materials.join(', ')})` : ''}`).join('\n') : '- none'}`,
      `The caption carries:\n${g.captionCarries.length ? bullet(g.captionCarries) : '- nothing beyond the call to action'}`,
      `Call to action: ${g.cta}`,
      `Facts (the only facts the post and caption may state):\n${g.facts.length ? g.facts.map((f, i) => `${i + 1}. ${f.claim}`).join('\n') : 'None.'}`,
      ...(g.forTheMaker ? [`Notes for the maker: ${g.forTheMaker}`] : []),
    );
  }
  if (parts.includes('frames')) {
    out.push('## 2. Frame by frame', c.frames.usesPost);
    const hookOf = hookPartsByName(c.frames.frames[0], g.hook);
    for (const f of c.frames.frames) {
      out.push(`### Frame ${f.n}: ${f.job}\n${f.elements.map((el) => elementLine(el, byFrame.get(f.n), f.n === 1 ? hookOf.get(el.name) : undefined)).join('\n')}`);
    }
  }
  if (parts.includes('direction')) {
    const d = c.direction;
    out.push(
      '## 3. Direction',
      d.usesPost,
      `Looks: ${d.looks.join(', ')}`,
      `Color:\n${bullet(d.color)}`,
      `Space:\n${bullet(d.space)}`,
      `Text:\n${d.text.map((t) => `- ${t.role}: ${t.font}, ${t.size}, ${t.presence}`).join('\n')}`,
      `Durable assets:\n${d.durableAssets.length ? d.durableAssets.map((a) => `- ${a.asset}: ${a.use}`).join('\n') : '- none'}`,
      `Reading order:\n${bullet(d.readingOrder)}`,
    );
  }
  if (parts.includes('limits')) out.push('## 4. Limits', c.limits.usesPost, c.limits.lines.map((l) => `- [${l.kind}] ${l.text}`).join('\n'));
  if (parts.includes('assets')) {
    out.push('## 5. Assets', c.assets.usesPost, c.assets.rows.map((a) => `- ${a.element} · ${a.tool} · ${a.how}${a.inputs.length ? ` · made from: ${a.inputs.join(', ')}` : ''}${(a.fallbackMakes ?? []).length ? ` · fallback makes: ${(a.fallbackMakes ?? []).map((m) => `${m.tool}: ${m.how}`).join('; ')}` : ''} · fallback: ${a.fallback} · usable when: ${a.usableWhen} · ok to show: ${a.okToShow}`).join('\n') || '- none');
  }
  if (parts.includes('checks')) {
    const k = c.checks;
    out.push('## 6. Checks', k.usesPost, `Weak spots:\n${bullet(k.weakSpots)}`, `Facts:\n${bullet(k.facts)}`, `Landing:\n${bullet(k.landing)}`);
  }
  return out.join('\n\n');
}

// ---------- writing node ----------

export function buildWriterSystem(): string {
  return [
    'You write every word on one post for our Instagram page, except the hook, which is fixed: the words on its first frame. You work from the post\'s charter, with the inspiring post in front of you.',
    writingNodeCard(),
    `# Where your taste comes from

The inspiring post first: how its words sound, how much each one says, its rhythm and its register. Carry that over to our point, in the viewer's own terms. Where a working factor names how the inspiring post's words work, ours work the same way on our subject. The charter tells you where words go, what each must get across and the room it has.`,
    `# What must hold

- Write exactly one text for every slot you are given, and no others. The caption is written elsewhere.
- Each text gets across what its slot "says", in its frame's job, and fits its room.
- A line states a fact only when it is one of the charter's facts, and states it exactly as the fact gives it.
- Each line adds what the hook and the lines before it left out.
- The charter's checks describe what the finished post must pass; write so it passes them.`,
    SHORT_COPY_CHECKLIST,
  ].join('\n\n');
}

/** The slots the writer fills: every words element with text 'write'. */
export function writeSlots(c: Charter): { frame: number; element: string }[] {
  return c.frames.frames.flatMap((f) => f.elements.filter((el) => el.kind === 'words' && el.text === 'write').map((el) => ({ frame: f.n, element: el.name })));
}

export function renderWriterUser(c: Charter, fix?: { words: Words; orders: string[] }): string {
  const slots = writeSlots(c).map((s) => `- frame ${s.frame} · ${s.element}`);
  return [
    charterText(c, ['glance', 'frames', 'direction', 'limits', 'checks']),
    '# Your slots',
    slots.join('\n'),
    ...(fix
      ? [
          '# Fix',
          'The reviewer read the finished post. Change only what these orders name, keep every other slot exactly as it is, and return every slot.',
          fix.orders.map((o) => `- ${o}`).join('\n'),
          '# The words now',
          fix.words.slots.map((s) => `- frame ${s.frame} · ${s.element}: "${s.text}"`).join('\n'),
        ]
      : []),
    'The inspiring post\'s images follow.',
  ].join('\n\n');
}

// ---------- composer ----------

/** `kitReference` is the frame kit's own reference (frame-kit.ts): the shell, its fonts, tokens, classes and icons. */
export function buildComposerSystem(kitReference: string): string {
  return [
    `You lay out one post for our Instagram page. Each frame is HTML placed inside a fixed page shell and rendered at ${FRAME_W}×${FRAME_H}. You work from the post's charter, the finished words and the assets, with the inspiring post in front of you.`,
    `# What must hold

- Every element of a frame appears in that frame, wrapped in one tag with data-el set to its exact element name. An element holds what its line and its asset row describe, and nothing more; nothing appears outside the elements but the background the charter names and a scrim that keeps words readable.
- A words element holds exactly its words, character for character: you never change, add or drop a word.
- Pictures and marks use only the files you are given, by their path; an element drawn for each frame uses that frame's file. Rows marked for you to draw are drawn in HTML, CSS or inline SVG; rows marked as a fallback follow the row's fallback.
- A critter scene is one finished picture: place it whole, full-bleed or as a panel, never cut out or layered over another picture, and set words over it only in the room its row or frame line leaves for them.
- Our colors, as the Helios design system defines them. Type, backgrounds and other materials are the ones the charter names, by their ids among the kit's materials.
- The charter's carry lines say how each working factor reaches the post: build each so a viewer gets from our frame what they get from the inspiring post's.
- The charter's direction decides the looks, the color, the space, the text sizes and presence, the durable assets' use and the reading order. Its limits hold.
- No text smaller than ${MIN_TEXT_PX}px. Nothing that matters within ${EDGE_MARGIN_PX}px of an edge. Nothing overflows its box or leaves the frame. Words over a picture keep a contrast of at least ${MIN_TEXT_CONTRAST}:1 against what is under them.`,
    `# How you work

1. Look at the inspiring post's images and the assets. Plan each frame from its job and the reading order.
2. Submit every frame with submit_frames. Code renders each one and measures it.
3. When the render reports problems, fix exactly those and submit every frame again.`,
    kitReference.trim(),
  ].join('\n\n');
}

// ---------- caption ----------

/** `voice` is readHeliosVoice(): the page's one caption voice (lib/social/voice). */
export function buildCaptionSystem(voice: string): string {
  return [
    'You write the caption for one post on our Instagram page, in our page\'s voice. You work from the post\'s charter and see the finished post. Reply with the caption only.',
    voice.trim(),
    `# What must hold

- Its first line is all a viewer sees before "more", so it earns the tap: the post's point as the viewer's own stake, in their words, never the hook word for word. When the charter names a study behind our claim, the line's first words name that study and what it found.
- The caption continues the post's one point and opens no second story.
- It carries what the charter says the caption carries.
- It adds what a viewer who liked the post would want next, and ends on the post's call to action.
- It states a fact only when it is one of the charter's facts, exactly as the fact gives it.
- It never writes a line about our page and never names Helios: code adds that line after the caption.`,
  ].join('\n\n');
}

// ---------- reviewer ----------

/** How a made-up scene shows it is ours (G39): the architect's fixed rules state it, a standing check judges it. */
export const MADE_UP_SCENES =
  "a made-up scene or exchange shows it is ours by its staging (acted by our critters as themselves, or by a recognized image's stand-in, or said in our own voice), no words on the post call it made up or not real, and it never passes off a real person's words, a real exchange or an invented person as genuine";

/** Checks every post must pass, whatever its charter says (IDEA row 30). */
export const STANDING_CHECKS: readonly string[] = [
  "Passes when the post and its caption state only the charter's facts, each as the fact gives it.",
  'Passes when everything shown is ours to show: our own assets, drawings, or media whose row says why it may be shown.',
  'Passes when nothing on the post could mislead a viewer or embarrass the page.',
  'Passes when every word on the post can be read at phone size, and every picture stands clear of what is behind it.',
  "Passes when what our post is about is pictured on the post, a real thing as itself, whenever it can be pictured, and the cover shows first what the charter says meets the eye first.",
  'Passes when slides that do the same job share one layout and type.',
  `Passes when ${MADE_UP_SCENES}.`,
];

/** Standing checks that compare ours with the inspiring post; a post with none skips them. */
export const INSPIRED_CHECKS: readonly string[] = [
  "Passes when, besides the pictures the checks above ask for and a series' durable assets the charter names, the post holds nothing the inspiring post lacks, unless our point can't land without it and the caption couldn't carry it.",
  "Passes when each slide doing a job one of the inspiring post's slides does takes that slide's layout and type, in our fonts.",
];

/** One check per working factor the post carries (G19), built from the charter so the reviewer judges each against the inspiring post. */
export function factorChecks(c: Charter): string[] {
  return c.glance.carry.map((k) => {
    const f = c.glance.factors[k.factor - 1];
    const what = f ? `${f.what} (${f.effect})` : `factor ${k.factor}`;
    return `Passes when ours carries factor ${k.factor} as well as the inspiring post does: ${what}. Planned as: ${k.how}`;
  });
}

/** When a study backs the post's claim, the caption's first words name it and what it found (G48, G56, G62). */
export function claimChecks(c: Charter): string[] {
  const proof = c.glance.proof > 0 ? c.glance.facts[c.glance.proof - 1] : undefined;
  return c.glance.ourClaim && proof ? [`Passes when the caption's first line opens by naming this study and what it found: ${proof.claim}`] : [];
}

export function buildReviewerSystem(): string {
  return [
    'You review one finished post for our Instagram page against its charter, before Lucas sees it. You see the rendered frames in order, the inspiring post and the caption.',
    `# How you judge

- Judge each check from what is on the rendered frames and the caption, the way a viewer meets them on a phone.
- Judge a factor check side by side with the inspiring post: it passes when a viewer gets from ours what they get from theirs.
- A check passes or fails. A fail gets a note naming the frame and the element, and what is wrong.
- Judge the charter's checks, its limits and the standing checks; nothing else.`,
    `# Fix orders

For every failed check, give one fix order to the step that owns it: the writer for the words on the post but the hook, the caption step for the caption, the composer for the layout, the look, the sizes and where pictures sit, within the charter's direction. A failure no step in this pass can change gets no order and ships flagged: a picture that is wrong or missing, the hook's words, or the charter's direction itself. Say what must change, not the new words or the new layout: that step does its own job. Each fix runs once; what still fails ships with a flag for Lucas.`,
  ].join('\n\n');
}

/** Every check the review answers, numbered in this order: factor, weak spots, facts, landing, limits, standing. */
export function reviewChecks(c: Charter): { group: string; check: string }[] {
  const k = c.checks;
  return [
    ...factorChecks(c).map((check) => ({ group: 'factor', check })),
    ...k.weakSpots.map((check) => ({ group: 'weak_spots', check })),
    ...claimChecks(c).map((check) => ({ group: 'facts', check })),
    ...k.facts.map((check) => ({ group: 'facts', check })),
    ...k.landing.map((check) => ({ group: 'landing', check })),
    ...c.limits.lines.map((l) => ({ group: 'limits', check: `Passes when this limit holds: ${l.text}` })),
    ...[...STANDING_CHECKS, ...(c.cardPostId ? INSPIRED_CHECKS : [])].map((check) => ({ group: 'standing', check })),
  ];
}

export function renderReviewerUser(c: Charter, words: Words, caption: string): string {
  return [
    charterText(c, ['glance', 'frames', 'direction', 'assets'], words),
    `# The checks to judge\nAnswer every one, by its number.\n${reviewChecks(c).map((x, i) => `${i + 1}. [${x.group}] ${x.check}`).join('\n')}`,
    `# The caption\n${caption}`,
    c.cardPostId ? 'The rendered frames follow in order, then the inspiring post\'s images.' : 'The rendered frames follow in order.',
  ].join('\n\n');
}
