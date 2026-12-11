/**
 * Offline stand-ins for the makers (`--stub` runs and tests): canned answers for the writing node,
 * the caption and the reviewer; the composer's requests (those carrying the submit_frames tool) go to
 * the composer's own stub. Nothing here reaches a network.
 *
 * The canned writer reads its slots back from the "# Your slots" list in its user message; in fix
 * mode it rewrites the slots the orders name. The canned reviewer reads the checks back from its user
 * message and, by default, fails one check on a charter's first review (the first working-factor
 * check when there is one, with one writer and one composer order) and passes everything after, so a
 * stub run exercises the fix pass.
 */
import type Anthropic from '@anthropic-ai/sdk';

import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

import { stubComposerAnswer } from './composer';
import type { CheckGroup } from './post-types';

type Usage = { input: number; output: number; cacheRead: number };

function message(model: string, content: unknown[], u: Usage): Anthropic.Message {
  return {
    id: 'msg_stub_maker',
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: u.input,
      output_tokens: u.output,
      cache_read_input_tokens: u.cacheRead,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      server_tool_use: null,
      service_tier: null,
    },
  } as Anthropic.Message;
}

const jsonReply = (model: string, value: unknown, u: Usage) => message(model, [{ type: 'text', text: JSON.stringify(value) }], u);

/** All the text of the first user message. */
export function userText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const first = params.messages[0];
  if (!first) return '';
  if (typeof first.content === 'string') return first.content;
  return first.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
}

function systemText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const s = params.system;
  if (!s) return '';
  return typeof s === 'string' ? s : s.map((b) => b.text).join('\n');
}

function schemaKeys(params: Anthropic.MessageCreateParamsNonStreaming): string[] {
  const oc = (params as unknown as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config;
  return Object.keys(oc?.format?.schema?.properties ?? {});
}

/** A section of the text from a heading line to the next heading of the same or higher level. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return '';
  const level = /^#+/.exec(heading)?.[0].length ?? 1;
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    const h = /^(#+) /.exec(l);
    if (h && h[1]!.length <= level) break;
    out.push(l);
  }
  return out.join('\n');
}

const charterTitle = (text: string) => /^# Charter: (.*)$/m.exec(text)?.[1] ?? '';

/** The writer's slots, read back from "# Your slots". */
export function slotsFromUser(text: string): { frame: number; element: string }[] {
  return section(text, '# Your slots')
    .split('\n')
    .map((l) => /^- frame (\d+) · (.+)$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ frame: Number(m[1]), element: m[2]!.trim() }));
}

const pretty = (element: string) => element.replace(/[-_]+/g, ' ').trim();

function writerAnswer(text: string): { slots: { frame: number; element: string; text: string }[] } {
  const slots = slotsFromUser(text);
  const fix = section(text, '# Fix');
  if (!fix) return { slots: slots.map((s) => ({ ...s, text: `Stub words for the ${pretty(s.element)}` })) };
  const now = new Map(
    section(text, '# The words now')
      .split('\n')
      .map((l) => /^- frame (\d+) · (.+?): "(.*)"$/.exec(l.trim()))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => [`${m[1]}:${m[2]}`, m[3]!] as const),
  );
  return {
    slots: slots.map((s) => {
      const named = fix.includes(`frame ${s.frame} · ${s.element}`) || fix.includes(s.element);
      return { ...s, text: named ? `Fixed words for the ${pretty(s.element)}` : now.get(`${s.frame}:${s.element}`) ?? `Stub words for the ${pretty(s.element)}` };
    }),
  };
}

/** The checks the reviewer is asked to judge, read back from its numbered list ("n. [group] check"). */
export function checksFromUser(text: string): { n: number; group: CheckGroup; check: string }[] {
  const out: { n: number; group: CheckGroup; check: string }[] = [];
  for (const m of section(text, '# The checks to judge').matchAll(/^(\d+)\. \[([a-z_]+)\] (.+)$/gm)) {
    out.push({ n: Number(m[1]), group: m[2] as CheckGroup, check: m[3]! });
  }
  return out;
}

/** The first written words element in the reviewer's charter text: its frame and name. */
function firstWrittenElement(text: string): { frame: number; element: string } | null {
  let frame = 0;
  const lines = text.split('\n');
  for (const [i, l] of lines.entries()) {
    const f = /^### Frame (\d+):/.exec(l);
    if (f) frame = Number(f[1]);
    const el = /^- (\S+) \(words;/.exec(l);
    if (el && frame && lines[i + 1]?.trim().startsWith('Says:')) return { frame, element: el[1]! };
  }
  return null;
}

export interface MakerStubOptions {
  /** 'first' (default): fail one check on a charter's first review only; 'always': on every review; 'never'. */
  reviewerFails?: 'first' | 'always' | 'never';
}

/** Canned makers. One instance keeps per-charter review counts, so share it across a run. */
export function stubMakersCreate(opts: MakerStubOptions = {}): MessagesCreate {
  const reviews = new Map<string, number>();
  const mode = opts.reviewerFails ?? 'first';
  return async (params) => {
    const tools = (params.tools ?? []).map((t) => t.name);
    if (tools.includes('submit_frames')) return stubComposerAnswer(params);
    const keys = schemaKeys(params);
    const text = userText(params);
    if (keys.includes('slots')) return jsonReply(params.model, writerAnswer(text), { input: 6_000, output: 900, cacheRead: 3_500 });
    if (keys.includes('checks')) {
      const title = charterTitle(text);
      const n = (reviews.get(title) ?? 0) + 1;
      reviews.set(title, n);
      const fail = mode === 'always' || (mode === 'first' && n === 1);
      const expected = checksFromUser(text);
      const failing = expected.find((c) => c.group === 'factor') ?? expected[0];
      const target = firstWrittenElement(text);
      const checks = expected.map((c) => {
        const bad = fail && c === failing;
        return { ...c, pass: !bad, note: bad ? `Stub: on frame ${target?.frame ?? 1}${target ? `, ${target.element}` : ''} the factor does not land as it does in the original yet.` : '' };
      });
      const fixes = fail
        ? [
            { to: 'writer', frame: target?.frame ?? null, element: target?.element ?? null, fix: 'Make the line say the point more plainly.' },
            { to: 'composer', frame: target?.frame ?? 1, element: null, fix: 'Give the main line more room and more contrast.' },
          ]
        : [];
      return jsonReply(params.model, { checks, fixes }, { input: 9_000, output: 1_400, cacheRead: 2_500 });
    }
    if (systemText(params).startsWith('You write the caption')) {
      const title = charterTitle(text);
      const caption = `Stub caption for "${title}". It carries the post's one point a step further, the way a reader who liked it would want, then asks the question.\n\nSecond paragraph, so the page shows the fold after two lines.\n\nComment below.`;
      return message(params.model, [{ type: 'text', text: caption }], { input: 4_500, output: 250, cacheRead: 2_000 });
    }
    throw new Error('stubMakersCreate: request is not one of the makers');
  };
}
