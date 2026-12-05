/**
 * Offline stand-ins for the architect (`--stub` runs and tests): a canned Opus answer and canned
 * asset banks. Nothing here reaches a network or a database.
 *
 * A request is the architect's when submit_charter is among its tools. The first turn searches once
 * (when web_search is offered), opens a look and asks a bank; the next turn submits a charter built to
 * pass validateCharter for the brief in the first user message: frames to fit the brief's format, a
 * replaced borrowed trick (so the lab shows a "changed" field and a change note), and every brief fact
 * kept but the last when there are two or more.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { CAPABILITIES, LOOKS } from '@/lib/capabilities';
import type { PostFormat } from '@/lib/wild-card/ideator/types';
import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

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

/** The brief's format and fact count, read back from the architect's first user message. */
export function briefFromUser(text: string): { format: PostFormat; facts: number } {
  const format = (/^Format: (photo|carousel|reel)$/m.exec(text)?.[1] ?? 'carousel') as PostFormat;
  const start = text.indexOf('\nFacts:\n');
  const end = text.indexOf('# The inspiring post');
  const section = start >= 0 ? text.slice(start, end > start ? end : undefined) : '';
  const facts = section.split('\n').filter((l) => /^\d+\. /.test(l)).length;
  return { format, facts };
}

const toolNamed = (id: string) => CAPABILITIES.find((c) => c.id === id)?.name ?? DURABLE_ASSET_TOOL;

/** A charter that passes validateCharter for a brief of this format and fact count (submit_charter's snake_case input). */
export function stubCharterInput(b: { format: PostFormat; facts: number }): Record<string, unknown> {
  const reel = b.format === 'reel';
  const words = (name: string, tags: string[], what: string, says: string, room: string) => ({ name, kind: 'words', tags, what, text: 'write', says, room });
  const hook = { name: 'hook-line', kind: 'words', tags: ['hook'], what: 'The hook, large, top third of frame 1', text: 'hook', says: null, room: 'One line, at most eight words' };
  const logo = { name: 'brand-logo', kind: 'mark', tags: ['identity', 'proof'], what: "The named tool's logo, small, beside the step", text: null, says: null, room: null };
  const screen = { name: 'setting-screen', kind: 'picture', tags: ['proof', 'trick'], what: 'A drawn settings toggle, switched off', text: null, says: null, room: null };
  const sound = { name: 'click-sound', kind: 'sound', tags: ['trick'], what: 'A soft switch click as the toggle flips', text: null, says: null, room: null };
  const cta = words('cta-line', ['cta'], 'The call to action, centred on the last frame', 'Ask viewers to comment the tool they want a switch for', 'One short line');

  const frames =
    b.format === 'photo'
      ? [{ n: 1, job: 'Stop the scroll and land the whole point at once', seconds: null, elements: [hook, screen, logo, cta] }]
      : [
          { n: 1, job: 'Stop the scroll with the question', seconds: reel ? 2.5 : null, elements: [hook, screen] },
          {
            n: 2,
            job: 'Show the one step that answers it',
            seconds: reel ? 4 : null,
            elements: [words('step-line', ['message', 'value'], 'The exact path, one step a line', 'Where the switch lives, in the order you tap', 'Up to four short lines'), logo, ...(reel ? [sound] : [])],
          },
          { n: 3, job: 'Close on the call to action', seconds: reel ? 3 : null, elements: [cta] },
        ];

  const keep = Array.from({ length: b.facts >= 2 ? b.facts - 1 : b.facts }, (_, i) => i + 1);
  const changeNote: unknown[] = [
    { field: 'borrowed_trick', change: 'The toggle appears twice: once on, once missing', why: 'The missing toggle makes the contrast land without extra words' },
  ];
  if (b.facts >= 2) changeNote.push({ field: 'facts', change: `Drops brief fact ${b.facts}, keeping the rest`, why: 'It needs a slide of its own and blurs the one point' });

  return {
    replace: { hook: null, borrowed_trick: 'Stub replacement: the question answered by one toggle, then a missing toggle', format: null },
    facts: { keep, added: [] },
    glance: {
      use_of_post: ['We take its question-then-toggle payoff and render it as our own drawn settings screen'],
      borrowed: ['The wish asked as a question', 'One clean toggle on an empty frame'],
      ours: ['The contrast frame', 'Helios colours and type'],
    },
    frames: { uses_post: 'Frame 1 mirrors the original question; the toggle frame mirrors its payoff', frames },
    direction: {
      uses_post: 'Same calm, empty frames as the original, in our colours',
      look: LOOKS[0]?.id ?? 'helios-design-system',
      color: ['Off-white ground, ink text', 'Orange only on the toggle'],
      space: ['At least half of each frame stays empty'],
      text: [
        { role: 'hook-line', font: 'Pragmatica Extended', size: 'Largest on the post', presence: 'Dominant' },
        { role: 'step-line', font: 'Roboto', size: 'Body', presence: 'Quiet, left aligned' },
      ],
      durable_assets: [{ asset: 'Helios wordmark', use: 'Small, bottom corner of the last frame' }],
      reading_order: b.format === 'photo' ? ['hook-line', 'setting-screen', 'brand-logo', 'cta-line'] : ['hook-line', 'setting-screen', 'step-line', 'cta-line'],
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
        { element: 'setting-screen', tool: toolNamed('feed-slides'), how: 'Drawn toggle component, off state', fallback: 'A plain labelled switch shape', usable_when: 'The label is legible at phone size', ok_to_show: 'We draw it ourselves' },
        { element: 'brand-logo', tool: toolNamed('logo-bank'), how: 'logos bank: the named company', fallback: 'The company name set in type', usable_when: 'The bank has a reviewed file', ok_to_show: 'Licensed logo with its credit line' },
        ...(reel ? [{ element: 'click-sound', tool: toolNamed('sound-and-music'), how: 'A soft UI click from the screened library', fallback: 'No sound on the flip', usable_when: 'It passed the voice screen', ok_to_show: 'Library sound cleared for reuse' }] : []),
      ],
    },
    checks: {
      uses_post: 'A viewer of the original would see the same payoff, made ours',
      weak_spots: ['Passes when a viewer with no context can restate the point', 'Passes when no line merely reports an announcement'],
      trick: ['Passes when the toggle is the payoff, alone on its frame'],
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
