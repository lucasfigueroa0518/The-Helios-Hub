import type Anthropic from '@anthropic-ai/sdk';
import type { AgentClient } from './agent';
import { EDITOR_MODEL } from './editor';
import type { CompleteUsage } from './editor';
import type { FollowOn } from './kit';

// The before/after check: does the render show what the person asked for, and nothing they didn't?
// No caching and no tools here (the stub in the tests tells this call apart by the missing `tools` key).

export type Verdict = { done: string[]; misses: string[]; unasked: string[]; pass: boolean };

/** One redrawn frame: its before and after pictures under the frame's id (before is null for a frame that is new). */
export type FramePair = { id: string; before: string | null; after: string };

export type CheckInput = {
  request: string;
  attachments: string[];
  /** The redrawn frames, as labelled pairs ("slide-3 before" / "slide-3 after"). */
  frames?: FramePair[];
  /** Pictures that could not be placed on a frame (a video's stills), shown unlabelled after the pairs. */
  before: string[];
  after: string[];
  diff: string[];
  follows: FollowOn[];
  excused: string[];
  notes: string[];
};

/** Before and after images together, split evenly. */
export const CHECK_MAX_IMAGES = 40;
export const CHECK_MAX_TOKENS = 1200;
const VALUE_MAX = 200;

export const CHECK_INSTRUCTION = [
  `You check a revision of a social post. Compare the before and after images and the diff against the person's words.`,
  `List each part they asked for that was made in "done", each part that was not made in "misses", and each change nobody asked for in "unasked".`,
  `Items listed under follows and excused are expected: never list them.`,
  `What the asked change brings with it is part of it, never "unasked". A theme, backdrop or color change brings the template's own styling for that color: text, label and date colors, icons, dots, arrows, links, accent words, the logo's ring and glow, the ground's pattern. A new photo brings its crop, framing and credit, and its copy wherever the post shows that photo (a cover's preview). A frame added or taken away brings the counters and counts that follow it.`,
  `Judge what changed, not taste: whether a color or photo suits the post is not yours to call.`,
  `Still list under "unasked" what is broken, even inside the asked change: a blank or broken frame, a lost logo or lost words, counters or counts that don't match the frames, copy rewritten or a layout rebuilt that the ask did not need, a frame removed or added that nobody asked for.`,
  `Data in the diff that does not show on the post (logs, stored copies of the same picture, ids) is never "unasked".`,
  `Only the frames this revision redrew are shown, as pairs labelled by frame ("<frame> before" and "<frame> after"). Frames not shown were not redrawn and are unchanged: never count them as removed or missing.`,
  `Sound can't be seen: judge sound changes from the diff.`,
  `With no images, judge from the diff.`,
  `Reply with one JSON object only: {"done":[],"misses":[],"unasked":[]}`,
].join('\n');

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);

function verdictOf(done: string[], misses: string[], unasked: string[]): Verdict {
  return { done, misses, unasked, pass: misses.length === 0 && unasked.length === 0 };
}

/** The miss a reply that can't be read becomes. */
export const UNREADABLE_MISS = 'the check could not be read';

/** Reads the checker's reply; a reply that can't be read is a miss, so it never passes by accident. */
export function parseVerdict(text: string): Verdict {
  const unreadable = verdictOf([], [UNREADABLE_MISS], []);
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced ? fenced[1]! : text).trim();
  const from = body.indexOf('{');
  const to = body.lastIndexOf('}');
  if (from < 0 || to <= from) return unreadable;
  try {
    const o = JSON.parse(body.slice(from, to + 1)) as Record<string, unknown>;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return unreadable;
    // All three lists must be there; anything less is not a verdict.
    if (!Array.isArray(o.done) || !Array.isArray(o.misses) || !Array.isArray(o.unasked)) return unreadable;
    return verdictOf(strings(o.done), strings(o.misses), strings(o.unasked));
  } catch {
    return unreadable;
  }
}

const cut = (s: string) => (s.length > VALUE_MAX ? `${s.slice(0, VALUE_MAX)}...` : s);
const show = (v: unknown): string => cut(typeof v === 'string' ? JSON.stringify(v) : v === undefined ? 'nothing' : JSON.stringify(v));

/** Lines naming what changed between two recipes, like `slides/3/headline: "Old" → "New"`. Unchanged fields are left out. */
export function recipeDiff(before: unknown, after: unknown, max = 80): string[] {
  const lines: string[] = [];
  const walk = (a: unknown, b: unknown, at: string) => {
    if (lines.length >= max) return;
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
    if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) {
      const keys = Array.isArray(a) ? Array.from({ length: Math.max(a.length, Array.isArray(b) ? b.length : 0) }, (_, i) => String(i)) : [...new Set([...Object.keys(a), ...Object.keys(b)])];
      for (const k of keys) walk(a[k], b[k], at ? `${at}/${k}` : k);
      return;
    }
    lines.push(`${at || '(whole recipe)'}: ${show(a)} → ${show(b)}`);
  };
  walk(before, after, '');
  return lines.slice(0, max);
}

type Block = Anthropic.TextBlockParam | Anthropic.ImageBlockParam;

/** Evenly spaced picks, so a long list keeps its first and last. */
function pick<T>(files: T[], n: number): T[] {
  if (files.length <= n) return files;
  if (n <= 1) return files.slice(0, n);
  return Array.from({ length: n }, (_, i) => files[Math.round((i * (files.length - 1)) / (n - 1))]!);
}

async function imageBlocks(label: string, files: string[], readImage: (p: string) => Promise<Anthropic.ImageBlockParam | null>): Promise<Block[]> {
  const out: Block[] = [];
  let n = 0;
  for (const f of files) {
    const img = await readImage(f);
    if (!img) continue;
    n += 1;
    out.push({ type: 'text', text: `${label} image ${n}:` }, img);
  }
  return out;
}

/** Each frame's before then after, labelled by its id. A frame with no before says so; one whose after can't be read is left out. */
async function pairBlocks(frames: FramePair[], readImage: (p: string) => Promise<Anthropic.ImageBlockParam | null>): Promise<Block[]> {
  const out: Block[] = [];
  for (const f of frames) {
    const after = await readImage(f.after);
    if (!after) continue;
    const before = f.before ? await readImage(f.before) : null;
    if (before) out.push({ type: 'text', text: `${f.id} before:` }, before);
    else out.push({ type: 'text', text: `${f.id} before: (none: this frame is new or its old picture could not be had)` });
    out.push({ type: 'text', text: `${f.id} after:` }, after);
  }
  return out;
}

const isUnreadable = (v: Verdict) => v.misses.length === 1 && v.misses[0] === UNREADABLE_MISS && !v.unasked.length;

/** Two calls' usage as one. */
function addUsage(a: CompleteUsage, b: CompleteUsage): CompleteUsage {
  const n = (x: number | null | undefined) => x ?? 0;
  return {
    ...a,
    input_tokens: n(a.input_tokens) + n(b.input_tokens),
    output_tokens: n(a.output_tokens) + n(b.output_tokens),
    cache_read_input_tokens: n(a.cache_read_input_tokens) + n(b.cache_read_input_tokens),
    cache_creation_input_tokens: n(a.cache_creation_input_tokens) + n(b.cache_creation_input_tokens),
  };
}

const list = (title: string, items: string[]) => (items.length ? `${title}:\n${items.map((i) => `- ${i}`).join('\n')}` : '');

export async function runChecker(
  client: AgentClient,
  readImage: (p: string) => Promise<Anthropic.ImageBlockParam | null>,
  input: CheckInput,
): Promise<{ verdict: Verdict; usage: CompleteUsage }> {
  try {
    const frames = pick(input.frames ?? [], Math.floor(CHECK_MAX_IMAGES / 2));
    const paired = await pairBlocks(frames, readImage);
    const half = Math.floor((CHECK_MAX_IMAGES - 2 * frames.length) / 2);
    const before = await imageBlocks('Before', pick(input.before, half), readImage);
    const after = await imageBlocks('After', pick(input.after, half), readImage);
    const attached = await imageBlocks('Attached by the person', input.attachments, readImage);

    const text = [
      `The person's words:\n${input.request}`,
      list('Changes in the post data (the diff)', input.diff),
      list('Follow-on changes made on purpose (expected, do not list)', input.follows.map((f) => `${f.element}: ${f.what} (${f.why})`)),
      list('Excused (expected, do not list)', input.excused),
      list('Notes', input.notes),
    ]
      .filter(Boolean)
      .join('\n\n');

    const content: Block[] = [{ type: 'text', text }, ...attached, ...paired, ...before, ...after];
    const ask = async () => {
      const res = await client({
        model: EDITOR_MODEL,
        max_tokens: CHECK_MAX_TOKENS,
        system: [{ type: 'text', text: CHECK_INSTRUCTION }],
        messages: [{ role: 'user', content }],
      });
      return { verdict: parseVerdict(res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')), usage: res.usage };
    };
    const first = await ask();
    if (!isUnreadable(first.verdict)) return first;
    // A reply that can't be read is asked once more before it counts as a miss (cost-review 2026-12-14: 8b2c76e6's last check).
    const again = await ask();
    return { verdict: again.verdict, usage: addUsage(first.usage, again.usage) };
  } catch (e) {
    // The check never throws: a failed call is a miss that costs nothing we know of.
    const why = e instanceof Error ? e.message : String(e);
    return { verdict: verdictOf([], [`the check could not run: ${why}`], []), usage: { input_tokens: 0, output_tokens: 0 } };
  }
}
