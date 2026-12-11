/**
 * Offline stand-ins for the ideator (`--stub` runs and tests): canned Sonnet answers for the three
 * calls and canned hub sources. Nothing here reaches a network or a database.
 *
 * Requests are told apart by their tools (submit_ideas → brainstorm, submit_brief → brief) and by
 * output_config.format (the critic).
 */
import type Anthropic from '@anthropic-ai/sdk';

import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

import { capabilityNames } from './prompts';
import { HUB_SOURCES, type HubRow, type HubSource, type IdeatorSources, type PillarTitle } from './types';

type Usage = { input: number; output: number; cacheRead: number; searches: number };

function stubMessage(model: string, content: unknown[], stop: Anthropic.StopReason, u: Usage): Anthropic.Message {
  return {
    id: 'msg_stub_ideator',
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

/** Post ids from the pool index lines ("★ id · format · trick: …"), in order. */
export function poolIdsFromUser(text: string): string[] {
  const start = text.indexOf("# Tonight's pool");
  const end = text.indexOf("# Don't copy");
  if (start < 0) return [];
  const section = text.slice(start, end > start ? end : undefined);
  return section
    .split('\n')
    .map((l) => /^(?:★ )?(\S+) · /.exec(l.trim())?.[1])
    .filter((id): id is string => Boolean(id));
}

const toolNames = (params: Anthropic.MessageCreateParamsNonStreaming) => (params.tools ?? []).map((t) => t.name);

/**
 * Canned working factors (submit_ideas' and submit_brief's snake_case shape): one kept, one translated
 * that rests on a recognized image, one left with its reason. Slides stay within a one-slide card.
 */
export function stubFactorsInput(): Record<string, unknown>[] {
  return [
    { what: 'Three slides escalate one boss request at a time', effect: 'Each swipe raises the stakes, so the viewer keeps going', slide: 0, treatment: 'keep', why_leave: '', recognized: '' },
    { what: 'A famous reaction image opens the post', effect: 'The viewer gets the joke before reading a word', slide: 1, treatment: 'translate', why_leave: '', recognized: 'Distracted boyfriend' },
    { what: "The creator's own face in the corner of every slide", effect: 'Followers trust a face they know', slide: 0, treatment: 'leave', why_leave: "It is the creator's own face and reach, not ours to take", recognized: '' },
  ];
}
const hasFormat = (params: Anthropic.MessageCreateParamsNonStreaming) =>
  Boolean((params as unknown as { output_config?: { format?: unknown } }).output_config?.format);

function brainstormTurn(params: Anthropic.MessageCreateParamsNonStreaming): Anthropic.Message {
  const user = firstUserText(params);
  const ids = poolIdsFromUser(user);
  const search = toolNames(params).includes('web_search');
  if (params.messages.length === 1) {
    const content: unknown[] = [{ type: 'thinking', thinking: 'Reading the pool; opening the strongest card.', signature: 'stub-signature' }];
    if (search) {
      content.push(
        { type: 'server_tool_use', id: 'srvtoolu_stub_1', name: 'web_search', input: { query: 'AI agents news this week' } },
        {
          type: 'web_search_tool_result',
          tool_use_id: 'srvtoolu_stub_1',
          content: [{ type: 'web_search_result', title: 'Stub result', url: 'https://example.com/ai-agents', encrypted_content: 'stub', page_age: null }],
        },
      );
    }
    if (ids[0]) content.push({ type: 'tool_use', id: 'toolu_stub_open', name: 'open_card', input: { post_id: ids[0] } });
    content.push({ type: 'tool_use', id: 'toolu_stub_lookup', name: 'hub_lookup', input: { source: 'news', query: '', limit: 5 } });
    return stubMessage(params.model, content, 'tool_use', { input: 4_000, output: 900, cacheRead: 22_000, searches: search ? 1 : 0 });
  }
  // No pool: empty card ids, which pass only on a seeded night (an unseeded one fails the check, as it should).
  const card = (i: number) => (ids.length ? ids[i % ids.length]! : '');
  const tools = [capabilityNames()[0] ?? 'carousels'];
  const ideas = [0, 1, 2].map((i) => ({
    card_post_id: card(i),
    borrowed_trick: card(i) ? `The card's escalating three-step structure (stub ${i + 1})` : '',
    says: `Stub idea ${i + 1}: one concrete thing our audience can try with an AI assistant this week.`,
    source: 'The hub news lookup and one web search.',
    source_urls: ['https://example.com/ai-agents'],
    format: (['carousel', 'photo', 'carousel'] as const)[i],
    tools,
    hook: [`Stub hook ${i + 1}`],
    cta: 'Save it for later',
    facts: i === 0 ? ['Stub fact: the tool is free to try'] : [],
    factors: card(i) ? stubFactorsInput() : [],
    why_it_works: 'It shows a result people can copy tonight.',
  }));
  return stubMessage(params.model, [{ type: 'tool_use', id: 'toolu_stub_submit', name: 'submit_ideas', input: { ideas } }], 'tool_use', {
    input: 6_000,
    output: 2_400,
    cacheRead: 26_000,
    searches: 0,
  });
}

function criticAnswer(params: Anthropic.MessageCreateParamsNonStreaming): Anthropic.Message {
  const ids = [...firstUserText(params).matchAll(/^## (idea-\d+)$/gm)].map((m) => m[1]!);
  const ranked = ids.slice(0, 2);
  const answer = {
    cuts: ids.slice(2).map((id) => ({ idea_id: id, reason: 'overlap', rule: '', detail: 'Field Notes covered the same tool last week.' })),
    ranking: ranked.map((id, i) => ({ idea_id: id, why: i === 0 ? 'The clearest result to copy.' : 'Good, but the hook is weaker.' })),
    winner: ranked[0] ?? '',
    why: ranked.length ? 'It gives our audience a result they can copy tonight.' : '',
  };
  return stubMessage(params.model, [{ type: 'text', text: JSON.stringify(answer), citations: null }], 'end_turn', {
    input: 3_000,
    output: 1_200,
    cacheRead: 14_000,
    searches: 0,
  });
}

function briefAnswer(params: Anthropic.MessageCreateParamsNonStreaming): Anthropic.Message {
  // A brief with a card names why its post works; one from Lucas's topic has no post to read.
  const hasCard = !firstUserText(params).includes("No card: the idea comes from Lucas's topic.");
  const input = {
    title: 'One AI assistant trick to try this week',
    idea: 'Point: one AI assistant habit saves real time this week.\nWe say, in order:\n- the habit, in one plain step\n- the result, side by side with the usual way\nStance: practical and calm; avoid hype.',
    format: 'carousel',
    tools: [capabilityNames()[0] ?? 'carousels'],
    borrowed_trick: "The card's escalating three-step structure",
    factors: hasCard ? stubFactorsInput() : [],
    hook: ['You are using it wrong'],
    cta: 'Save it for later',
    facts: [{ claim: 'The tool is free to try', source_url: 'https://example.com/ai-agents' }],
    our_claim: '',
    proof: 0,
    cover: hasCard ? "Theirs: the app's screen as it really is. Ours: the assistant's screen as it really is." : '',
    dropped_facts: [],
    for_the_maker: '',
    stands: true,
  };
  return stubMessage(params.model, [{ type: 'tool_use', id: 'toolu_stub_brief', name: 'submit_brief', input }], 'tool_use', {
    input: 3_500,
    output: 1_500,
    cacheRead: 12_000,
    searches: 0,
  });
}

/** Canned Sonnet for the three ideator calls. */
export function stubIdeatorCreate(): MessagesCreate {
  return async (params) => {
    const names = toolNames(params);
    if (names.includes('submit_ideas')) return brainstormTurn(params);
    if (names.includes('submit_brief')) return briefAnswer(params);
    if (hasFormat(params)) return criticAnswer(params);
    throw new Error('stubIdeatorCreate: request is neither brainstorm, critic nor brief');
  };
}

const STUB_ROWS: Record<HubSource, HubRow[]> = {
  news: [
    { title: 'Stub lab ships a new AI agent', detail: 'Agents that book travel end to end.', date: '2026-12-02', url: 'https://example.com/news/agent' },
    { title: 'Stub model tops a coding benchmark', detail: 'A new open model leads on code tasks.', date: '2026-12-01', url: 'https://example.com/news/coding' },
  ],
  field_notes: [{ title: 'Stub Notes app', detail: 'Turns a voice memo into a to-do list.', date: '2026-11-30', url: 'https://example.com/tips/notes' }],
  drama: [{ title: 'The stub lab feud', detail: 'Two founders split over open weights.', date: '2023-05-01', url: null }],
  trivia: [{ title: 'Which company made the stub model?', detail: 'Answer: Stub Labs.', date: '2026-11-28', url: 'https://example.com/trivia' }],
  events: [{ title: 'Stub AI meetup', detail: 'boston · Stub Hall', date: '2026-12-10', url: 'https://example.com/events/meetup' }],
};

/** Canned hub sources: two pillars' recent titles and a few rows per lookup source. */
export function stubIdeatorSources(): IdeatorSources {
  return {
    async hubLookup(source, query, limit) {
      if (!(HUB_SOURCES as readonly string[]).includes(source)) throw new Error(`unknown source ${source}`);
      const words = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      return STUB_ROWS[source].filter((r) => words.every((w) => `${r.title} ${r.detail}`.toLowerCase().includes(w))).slice(0, limit);
    },
    async pillarTitles(now) {
      const day = now.toISOString().slice(0, 10);
      const rows: PillarTitle[] = [
        { pillar: 'Field Notes', title: 'Stub Notes app turns memos into to-dos', state: 'posted', date: day },
        { pillar: 'Explainer Reels', title: 'What is a context window?', state: 'scheduled', date: day },
        { pillar: 'Explainer Reels', title: 'Why models hallucinate', state: 'pooled', date: null },
      ];
      return rows;
    },
  };
}
