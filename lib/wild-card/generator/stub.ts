/**
 * Offline stand-ins for the architect (`--stub` runs and tests): a canned Opus answer and canned
 * asset banks. Nothing here reaches a network or a database.
 *
 * A request is the architect's when submit_charter is among its tools. The first turn searches once
 * (when web_search is offered), opens a look and asks a bank; the next turn submits a charter built to
 * pass validateCharter for the brief in the first user message: frames to fit the brief's format, one
 * carry per working factor the brief keeps or translates (with material ids), what the caption
 * carries, a blended picture made from the logo, a recognized-image row when a factor rests on one,
 * and every brief fact kept but the last when there are two or more (so the lab shows a change note).
 */
import type Anthropic from '@anthropic-ai/sdk';

import { CAPABILITIES, LOOKS } from '@/lib/capabilities';
import { TREATMENTS, type PostFormat, type Treatment } from '@/lib/wild-card/ideator/types';
import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

import { MATERIALS } from './materials';
import { DURABLE_ASSET_TOOL, type ArchitectSources } from './types';

type Usage = { input: number; output: number; cacheRead: number; searches: number };

function stubMessage(model: string, content: unknown[], stop: Anthropic.StopReason, u: Usage): Anthropic.Message {
  return {
    id: 'msg_stub_architect',
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: {
      input_tokens: u.input,
      output_tokens: u.output,
      cache_read_input_tokens: u.cacheRead,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      server_tool_use: u.searches ? { web_search_requests: u.searches } : null,
      service_tier: null,
    },
  } as Anthropic.Message;
}

function firstUserText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const first = params.messages[0];
  if (!first) return '';
  if (typeof first.content === 'string') return first.content;
  return first.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
}

/** What the stub reads back from a brief: its format, fact count and working factors (treatment, recognized image). */
export interface StubBrief {
  format: PostFormat;
  facts: number;
  factors?: { treatment: Treatment; recognized: string }[];
  /** The fact that proves the brief's claim; 0 or absent when it claims nothing. */
  proof?: number;
}

/** The brief's format, fact count and factors, read back from the architect's first user message (renderBrief, renderFactors). */
export function briefFromUser(text: string): Required<StubBrief> {
  const format = (/^Format: (photo|carousel|reel)$/m.exec(text)?.[1] ?? 'carousel') as PostFormat;
  const start = text.indexOf('\nFacts:\n');
  const end = text.indexOf('# The inspiring post');
  const section = start >= 0 ? text.slice(start, end > start ? end : undefined) : '';
  const facts = section.split('\n').filter((l) => /^\d+\. /.test(l)).length;
  const proof = Number(/^The study behind it: fact (\d+)$/m.exec(text)?.[1] ?? 0);
  const fStart = text.indexOf('Why the inspiring post works:\n');
  const fEnd = fStart >= 0 ? text.indexOf('\nHook: ', fStart) : -1;
  const factors: { treatment: Treatment; recognized: string }[] = [];
  if (fStart >= 0) {
    for (const line of text.slice(fStart, fEnd > fStart ? fEnd : undefined).split('\n')) {
      const head = /^\d+\. \[([a-z]+)\] /.exec(line);
      if (head && (TREATMENTS as readonly string[]).includes(head[1]!)) factors.push({ treatment: head[1] as Treatment, recognized: '' });
      const rec = /^\s+Recognized image: (.+)$/.exec(line);
      if (rec && factors.length) factors[factors.length - 1]!.recognized = rec[1]!.trim();
    }
  }
  return { format, facts, factors, proof };
}

const toolNamed = (id: string) => CAPABILITIES.find((c) => c.id === id)?.name ?? DURABLE_ASSET_TOOL;
/** The recognized-images tool's name (its note is Builder M's; the name is fixed by build-2-contract.md §3). */
export const RECOGNIZED_TOOL = CAPABILITIES.find((c) => c.id === 'recognized-images')?.name ?? 'Recognized images';
const materialOf = (kind: string): string[] => {
  const m = MATERIALS.find((x) => x.kind === kind);
  return m ? [m.id] : [];
};

/** A charter that passes validateCharter for a brief of this format, fact count and factors (submit_charter's snake_case input). */
export function stubCharterInput(b: StubBrief): Record<string, unknown> {
  const reel = b.format === 'reel';
  const words = (name: string, tags: string[], what: string, says: string, room: string) => ({ name, kind: 'words', tags, what, text: 'write', says, room });
  const hook = { name: 'hook-line', kind: 'words', tags: ['hook'], what: 'The hook, large, top third of frame 1', text: 'hook', says: null, room: 'One line, at most eight words' };
  const logo = { name: 'brand-logo', kind: 'mark', tags: ['identity', 'proof'], what: "The named tool's logo, small, beside the step", text: null, says: null, room: null };
  const screen = { name: 'setting-screen', kind: 'picture', tags: ['proof', 'trick'], what: 'A drawn settings toggle, switched off', text: null, says: null, room: null };
  const sound = { name: 'click-sound', kind: 'sound', tags: ['trick'], what: 'A soft switch click as the toggle flips', text: null, says: null, room: null };
  const cta = words('cta-line', ['cta'], 'The call to action, centred on the last frame', 'Ask viewers to comment the tool they want a switch for', 'One short line');
  // A blended picture made from the logo (G34), and the recognized image a factor rests on (G32).
  const blend = { name: 'blend-scene', kind: 'picture', tags: ['trick'], what: "A laptop on a desk with the named tool's logo on its screen", text: null, says: null, room: null };
  const factors = b.factors ?? [];
  const recognizedName = factors.find((f) => f.treatment !== 'leave' && f.recognized)?.recognized ?? '';
  const recognized = recognizedName
    ? [{ name: 'recognized-image', kind: 'picture', tags: ['hook', 'trick'], what: `The ${recognizedName} image, filling the top half`, text: null, says: null, room: null }]
    : [];

  const frames =
    b.format === 'photo'
      ? [{ n: 1, job: 'Stop the scroll and land the whole point at once', seconds: null, elements: [hook, ...recognized, screen, logo, blend] }]
      : [
          { n: 1, job: 'Stop the scroll with the question', seconds: reel ? 2.5 : null, elements: [hook, ...recognized, screen] },
          {
            n: 2,
            job: 'Show the one step that answers it',
            seconds: reel ? 4 : null,
            elements: [words('step-line', ['message', 'value'], 'The exact path, one step a line', 'Where the switch lives, in the order you tap', 'Up to four short lines'), logo, blend, ...(reel ? [sound] : [])],
          },
          { n: 3, job: 'Close on the call to action', seconds: reel ? 3 : null, elements: [cta] },
        ];

  // Drops the last brief fact when there are two or more, or the one before it when the last proves the claim.
  const drop = b.facts >= 2 ? (b.facts === b.proof ? b.facts - 1 : b.facts) : 0;
  const keep = Array.from({ length: b.facts }, (_, i) => i + 1).filter((n) => n !== drop);
  const changeNote: unknown[] = [];
  if (drop) changeNote.push({ field: 'facts', change: `Drops brief fact ${drop}, keeping the rest`, why: 'It needs a slide of its own and blurs the one point' });
  const carry = factors.flatMap((f, i) =>
    f.treatment === 'leave'
      ? []
      : [
          f.treatment === 'keep'
            ? { factor: i + 1, how: 'Same structure and density, one beat a frame', materials: materialOf('type-scale') }
            : { factor: i + 1, how: f.recognized ? `The ${f.recognized} image itself, found by name, opens the post` : 'Rebuilt in our own materials', materials: materialOf('background') },
        ],
  );

  return {
    facts: { keep, added: [] },
    glance: {
      use_of_post: ['We take its question-then-toggle payoff and render it as our own drawn settings screen'],
      borrowed: ['The wish asked as a question', 'One clean toggle on an empty frame'],
      ours: ['The contrast frame', 'Helios colours and type'],
      carry,
      caption_carries: ['The source behind each fact', 'Why the switch matters to people who use these tools every day'],
    },
    frames: { uses_post: 'Frame 1 mirrors the original question; the toggle frame mirrors its payoff', frames },
    direction: {
      uses_post: 'Same calm, empty frames as the original, in our colours',
      looks: [LOOKS[0]?.id ?? 'helios-design-system'],
      color: ['Off-white ground, ink text', 'Orange only on the toggle'],
      space: ['At least half of each frame stays empty'],
      text: [
        { role: 'hook-line', font: 'Pragmatica Extended', size: 'Largest on the post', presence: 'Dominant' },
        { role: 'step-line', font: 'Roboto', size: 'Body', presence: 'Quiet, left aligned' },
      ],
      durable_assets: [{ asset: 'Helios wordmark', use: 'Small, bottom corner of the last frame' }],
      reading_order: b.format === 'photo' ? ['hook-line', 'setting-screen', 'brand-logo'] : ['hook-line', 'setting-screen', 'step-line', 'blend-scene', 'cta-line'],
    },
    limits: {
      uses_post: 'Keep the original\'s one-idea-per-frame restraint',
      lines: [
        { text: 'At most twelve words on any frame', kind: 'code' },
        { text: 'The toggle reads as a real setting, not a mock-up', kind: 'check' },
      ],
    },
    assets: {
      uses_post: 'The original drew its UI; so do we',
      rows: [
        { element: 'setting-screen', tool: toolNamed('feed-slides'), how: 'Drawn toggle component, off state', inputs: [], fallback_makes: [], fallback: 'A plain labelled switch shape', usable_when: 'The label is legible at phone size', ok_to_show: 'We draw it ourselves' },
        { element: 'brand-logo', tool: toolNamed('logo-bank'), how: 'logos bank: the named company', inputs: [], fallback_makes: [], fallback: 'The company name set in type', usable_when: 'The bank has a reviewed file', ok_to_show: 'Licensed logo with its credit line' },
        {
          element: 'blend-scene',
          tool: toolNamed('ai-images'),
          how: 'A laptop on a plain desk, its screen showing the logo, soft window light, orange accent, no words',
          inputs: ['brand-logo'],
          fallback_makes: [],
          fallback: 'The logo alone on our plain background',
          usable_when: 'The logo reads clearly on the screen',
          ok_to_show: 'Generated scene; the logo is a licensed bank file',
        },
        ...(recognizedName
          ? [{ element: 'recognized-image', tool: RECOGNIZED_TOOL, how: recognizedName, inputs: [], fallback_makes: [{ tool: toolNamed('ai-images'), how: `A stand-in acting the ${recognizedName} beat in the same pose, in our colours, no words` }], fallback: 'The beat as two labelled panels in our type', usable_when: 'It is the same image as the original, clean', ok_to_show: 'A widely shared reaction image, used as commentary' }]
          : []),
        ...(reel ? [{ element: 'click-sound', tool: toolNamed('sound-and-music'), how: 'A soft UI click from the screened library', inputs: [], fallback_makes: [], fallback: 'No sound on the flip', usable_when: 'It passed the voice screen', ok_to_show: 'Library sound cleared for reuse' }] : []),
      ],
    },
    checks: {
      uses_post: 'A viewer of the original would see the same payoff, made ours',
      weak_spots: ['Passes when a viewer with no context can restate the point', 'Passes when the toggle is the payoff, alone on its frame'],
      facts: ['Passes when every claim on the post is a charter fact'],
      landing: ['Passes when the hook reads in under two seconds'],
    },
    change_note: changeNote,
  };
}

const toolNames = (params: Anthropic.MessageCreateParamsNonStreaming) => (params.tools ?? []).map((t) => t.name);

function firstBank(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const t = (params.tools ?? []).find((x) => x.name === 'bank_lookup') as unknown as { input_schema?: { properties?: { bank?: { enum?: string[] } } } } | undefined;
  return t?.input_schema?.properties?.bank?.enum?.[0] ?? 'logos';
}

/** Canned Opus for the architect. */
export function stubArchitectCreate(): MessagesCreate {
  return async (params) => {
    const names = toolNames(params);
    if (!names.includes('submit_charter')) throw new Error('stubArchitectCreate: request is not the architect');
    if (params.messages.length === 1) {
      const search = names.includes('web_search');
      const content: unknown[] = [{ type: 'thinking', thinking: 'Reading the brief and the post; checking the look and the logo bank.', signature: 'stub-signature' }];
      if (search) {
        content.push(
          { type: 'server_tool_use', id: 'srvtoolu_stub_arch', name: 'web_search', input: { query: 'canva generative ai off switch' } },
          {
            type: 'web_search_tool_result',
            tool_use_id: 'srvtoolu_stub_arch',
            content: [{ type: 'web_search_result', title: 'Stub result', url: 'https://example.com/canva-ai-switch', encrypted_content: 'stub', page_age: null }],
          },
        );
      }
      content.push(
        { type: 'tool_use', id: 'toolu_stub_look', name: 'open_look', input: { look: LOOKS[0]?.id ?? 'helios-design-system' } },
        { type: 'tool_use', id: 'toolu_stub_bank', name: 'bank_lookup', input: { bank: firstBank(params), query: 'openai', limit: 5 } },
      );
      return stubMessage(params.model, content, 'tool_use', { input: 5_000, output: 1_200, cacheRead: 30_000, searches: search ? 1 : 0 });
    }
    const input = stubCharterInput(briefFromUser(firstUserText(params)));
    return stubMessage(params.model, [{ type: 'tool_use', id: 'toolu_stub_charter', name: 'submit_charter', input }], 'tool_use', {
      input: 3_000,
      output: 4_000,
      cacheRead: 36_000,
      searches: 0,
    });
  };
}

const STUB_BANK_ROWS: Record<string, { title: string; detail: string; ref: string }[]> = {
  logos: [
    { title: 'OpenAI', detail: 'wordmark on a light plate, 800×220; credit "Logo: OpenAI"', ref: 'lib/social/render/assets/logos/openai.png' },
    { title: 'Canva', detail: 'wordmark on a light plate, 800×260; credit "Logo: Canva"', ref: 'lib/social/render/assets/logos/canva.png' },
  ],
  cutouts: [{ title: 'Sam Altman', detail: 'person cutout, transparent PNG 900×1100; credit "Stub, CC BY 2.0"', ref: 'explainers/real-case/bank/cutouts/sam-altman.png' }],
  photos: [{ title: 'Laptop on a desk', detail: '2400×1600, open licence, credit "Stub"; tags: laptop, desk', ref: 'https://example.com/photos/laptop.jpg' }],
};

/** Canned banks: a few rows each, matched on any query word. */
export function stubArchitectSources(): ArchitectSources {
  const banks = Object.keys(STUB_BANK_ROWS);
  return {
    banks,
    async bankLookup(bank, query, limit) {
      const rows = STUB_BANK_ROWS[bank];
      if (!rows) throw new Error(`unknown bank ${bank}`);
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return rows.filter((r) => !words.length || words.some((w) => `${r.title} ${r.detail}`.toLowerCase().includes(w))).slice(0, limit);
    },
  };
}
