/**
 * copy-caption-v31 (caption voice, 2026-12-13): the Trial Reel caption uses the
 * Helios voice file, and code writes the Helios line (heliosLine('text_on_screen',
 * post idea id)), posted after the call to action and before the hashtags. No
 * Helios context, shared rules, recent closings or Jev build-fit gate.
 *
 * Offline: Claude and Jev are stubs, and the database writes are recorders.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';
import type { Questions, SystemOneResult } from '@typesafe-ai/sdk';

import { assembleCopyPrompt, copyStaticSystem, type CopyInput } from '@/lib/reels/copy/assemble';
import { buildCopyVariants } from '@/lib/reels/copy/pick';
import {
  REPORT_COPY_TOOL,
  checkCopy,
  fullCaption,
  parseCopyReport,
  publishCopy,
  reportArtifacts,
  shortenAssembledCaption,
} from '@/lib/reels/copy/report';
import { COPY_PROMPT_VERSION, COPY_SKILL } from '@/lib/reels/copy/skill';
import type { CopyTarget, saveIdeaCopy } from '@/lib/reels/copy/store';
import type { CopyClient } from '@/lib/reels/copy/writer';
import type { JevRequest, JevRunner } from '@/lib/reels/jev/runner';
import { shipStoredCopy, writeTargetCopy } from '@/lib/reels/pipeline/copy';
import { HELIOS_CONTEXT } from '@/lib/social/captions/helios-context';
import { heliosLine } from '@/lib/social/captions/helios-line';
import { readHeliosVoice } from '@/lib/social/voice/voice';

const SEED = 'idea-1';
const READ = heliosLine('text_on_screen', SEED);
/** A model-written read stored on a v28/v29 row, before the line moved to code. */
const OLD_READ = 'For a dental practice, this means the front desk stops retyping intake forms. Helios builds that kind of handoff.';
const CAPTION = 'Story first line.\n\nMore detail, per TechCrunch.';
const CTA = 'Send this to the friend who built an app.';

function reportInput(extra: Record<string, unknown> = {}) {
  return {
    hook_drafts: ['a', 'b', 'c'],
    copy_draft: 'draft',
    caption_draft: 'draft',
    remaining_patterns: [],
    stake_options: ['a', 'b', 'c'],
    viewer_stake: 'Your passwords could be open to anyone.',
    tension: 'A deputy chased plates and a judge threw the case out.',
    on_screen_copies: ['Strong line one here', 'Strong line two here'],
    caption: CAPTION,
    call_to_action: CTA,
    outcome_note: '',
    hashtags: ['#AI', '#Security', '#Apps'],
    sources: [],
    ...extra,
  };
}

const MEMBER: CopyInput['members'][number] = {
  role: 'primary',
  sourceName: 'TechCrunch',
  headline: 'Databases exposed',
  body: 'Body text.',
  url: 'https://techcrunch.com/a',
  citationUrls: [],
  author: null,
  byline: null,
  publishTime: null,
};

test('v31 pins: the voice file leads the cached prefix; no Helios context, shared rules, closings or build line', () => {
  assert.equal(COPY_PROMPT_VERSION, 'copy-caption-v31');
  const statics = copyStaticSystem();
  assert.ok(statics.startsWith(readHeliosVoice()));
  assert.ok(!statics.includes(HELIOS_CONTEXT));
  const prompt = assembleCopyPrompt({ bucket: 'the_number', framework: 'arousal', members: [MEMBER], heliosSeed: SEED });
  const all = JSON.stringify(prompt);
  assert.doesNotMatch(all, /include_build_line|Recent captions|builder_read|recent closing/);
  assert.ok(!('builder_read' in (REPORT_COPY_TOOL.input_schema as { properties: Record<string, unknown> }).properties));
  assert.match(COPY_SKILL, /Never write a line about Helios or this page, and never name Helios anywhere in the caption or the call to action/);
});

test('the Helios line is code-written from the seed, never read from the report', () => {
  const call = parseCopyReport(reportInput({ builder_read: 'A model line about Helios.' }), SEED);
  assert.equal(call.builderRead, READ);
  assert.equal(call.working.builderRead, READ);
  assert.equal(parseCopyReport(reportInput(), SEED).builderRead, parseCopyReport(reportInput(), SEED).builderRead, 'same post, same line');
  assert.deepEqual(reportArtifacts(call), []);
});

test('fullCaption posts the body, the call to action, the Helios line, then the hashtags', () => {
  const posted = fullCaption(publishCopy(parseCopyReport(reportInput(), SEED), 'Strong line one here'));
  assert.equal(posted, `${CAPTION}\n\n${CTA}\n\n${READ}\n\n#AI #Security #Apps`);
  // A v28 row stored the read as the caption's last paragraph: it moves after the call to action and posts once.
  const v28 = fullCaption({ caption: `${CAPTION}\n\n${OLD_READ}`, builderRead: OLD_READ, callToAction: CTA, hashtags: ['#AI'] });
  assert.equal(v28, `${CAPTION}\n\n${CTA}\n\n${OLD_READ}\n\n#AI`);
  assert.equal(fullCaption({ caption: CAPTION, callToAction: CTA, hashtags: ['#AI'] }), `${CAPTION}\n\n${CTA}\n\n#AI`);
});

function stubJev(seen: JevRequest<Questions>[]): JevRunner {
  return {
    callCount: 0,
    async ask<const Q extends Questions>(request: JevRequest<Q>): Promise<SystemOneResult<Q>> {
      seen.push(request as JevRequest<Questions>);
      const id = request.sets[0]?.id;
      let answers: Record<string, unknown>;
      if (id === 'copy-story-match') answers = { sameStory: { type: 'noul', noul: 0.9 } };
      else if (id === 'full-story-cue') answers = { readsWell: { type: 'noul', noul: 0.8 } };
      else {
        const score = { type: 'score', score: 3.5, confidence: 0.8, probabilities: {}, legend: {} };
        answers = { plain: score, stake: score, loop: score, care: score, reward: score };
      }
      return { model: 'jev-test', answers, usage: { input_tokens: 80, output_tokens: 10 } } as unknown as SystemOneResult<Q>;
    },
  };
}

function scriptedClient(replies: unknown[], seen: Anthropic.MessageCreateParamsNonStreaming[]): CopyClient {
  return {
    messages: {
      async create(params) {
        seen.push(params);
        return {
          id: `msg_${seen.length}`,
          type: 'message',
          role: 'assistant',
          model: params.model,
          content: [{ type: 'tool_use', id: `t${seen.length}`, name: 'report_copy', input: replies[seen.length - 1] }],
          stop_reason: 'tool_use',
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 50 },
        } as unknown as Anthropic.Message;
      },
    },
  };
}

const TARGET: CopyTarget = {
  postIdeaId: SEED,
  rank: 1,
  bucket: 'the_number',
  framework: 'arousal',
  members: [MEMBER, { ...MEMBER, role: 'supporting', headline: 'Second take', body: 'Other body.' }],
};

test('writeTargetCopy saves the code-written line for the post idea and never asks Jev for a build fit', async () => {
  const sent: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const seen: JevRequest<Questions>[] = [];
  const saved: Array<Parameters<typeof saveIdeaCopy>[0]> = [];
  const outcome = await writeTargetCopy(scriptedClient([reportInput(), reportInput()], sent), 'run-1', 'slate-1', TARGET, {
    jev: stubJev(seen),
    save: async (row) => {
      saved.push(row);
      return true;
    },
    cost: async () => {},
  });
  assert.equal(outcome.ok, true);
  assert.equal(saved[0]!.report?.builderRead, READ);
  assert.ok(!seen.some((r) => r.sets[0]?.id === 'helios-build-fit'));
});

test('shipStoredCopy (ship-a-miss) posts the code-written line for the post idea', async () => {
  const call = parseCopyReport(reportInput(), 'some-other-seed');
  const { variants } = buildCopyVariants([{ call, error: null }], null, 'the_number');
  const saved: Array<Parameters<typeof saveIdeaCopy>[0]> = [];
  const shipped = await shipStoredCopy('run-1', 'slate-1', TARGET, variants, 0, { promptVersion: COPY_PROMPT_VERSION, model: 'm', inputTokens: 1, outputTokens: 1, usd: 0 }, {
    jev: stubJev([]),
    save: async (row) => {
      saved.push(row);
      return true;
    },
  });
  assert.equal(shipped.ok, true);
  assert.equal(saved[0]!.report?.builderRead, READ);
});

test('an over-limit caption keeps the Helios line and the call to action, and drops body paragraphs from just before them', () => {
  const first = 'The first paragraph stays in the caption. '.repeat(30).trim();
  const middle = 'The middle paragraph goes after the last. '.repeat(30).trim();
  const last = 'The last body paragraph goes first. '.repeat(30).trim();
  const call = parseCopyReport(reportInput({ caption: [first, middle, last].join('\n\n') }), SEED);
  const posted = fullCaption(publishCopy(call, 'Strong line one here'));
  assert.ok(posted.length <= 2_200);
  assert.ok(posted.endsWith(`\n\n${CTA}\n\n${READ}\n\n#AI #Security #Apps`));
  assert.ok(posted.startsWith(first));
  assert.equal(posted.includes(last), false);

  const assembled = [first, middle, last, 'Send this to a friend.', READ, '#AI #Apps'].join('\n\n');
  const shortened = shortenAssembledCaption(assembled);
  assert.ok(shortened.length <= 2_200);
  assert.ok(shortened.endsWith(`Send this to a friend.\n\n${READ}\n\n#AI #Apps`));
});

test('first person in the Helios line is not flagged; outside it, it still is', () => {
  const clean = parseCopyReport(reportInput(), SEED);
  assert.deepEqual(checkCopy(publishCopy(clean, 'Strong line one here'), 'the_number', []).firstPersonWords, []);
  const leaky = parseCopyReport(reportInput({ caption: 'Our story.\n\nMore detail.' }), SEED);
  assert.deepEqual(checkCopy(publishCopy(leaky, 'Strong line one here'), 'the_number', []).firstPersonWords, ['Our']);
});

test('publishReadiness posts a stored row as body, call to action, Helios line, hashtags (and a v28 row once)', async (t) => {
  const { openHubTestDb } = await import('./fixtures/social-hub/pglite');
  const { publishReadiness } = await import('@/lib/reels/music/publish');
  const { pg } = await openHubTestDb();
  const g = globalThis as { __outreachHubPool?: unknown };
  const hadPool = '__outreachHubPool' in g;
  const previousPool = g.__outreachHubPool;
  t.after(() => {
    if (hadPool) g.__outreachHubPool = previousPool;
    else delete g.__outreachHubPool;
  });
  g.__outreachHubPool = { query: (text: string, params?: unknown[]) => pg.query(text, params as unknown[]) };
  const [idea, slate, video, run] = [1, 2, 3, 4].map((n) => `72900000-0000-4000-8000-00000000000${n}`);
  await pg.query(`INSERT INTO reels.runs (id, trigger, status) VALUES ($1, 'scheduled', 'ok')`, [run]);
  await pg.query(`INSERT INTO reels.post_ideas (id) VALUES ($1)`, [idea]);
  await pg.query(`INSERT INTO reels.score_slates (id, run_id, ny_date, scored_at, pass1_version, pass2_version) VALUES ($1, $2, '2026-10-19', now(), 'p1', 'p2')`, [slate, run]);
  await pg.query(
    `INSERT INTO reels.idea_copy (slate_id, post_idea_id, prompt_version, model, bucket, framework, status, caption, call_to_action, hashtags, working)
     VALUES ($1, $2, 'copy-caption-v31', 'm', 'b', 'f', 'ok', $3, $4, ARRAY['#AI'], $5::jsonb)`,
    [slate, idea, CAPTION, CTA, JSON.stringify({ builderRead: READ })],
  );
  await pg.query(`INSERT INTO reels.video_jobs (id, post_idea_id, slate_id, status, finished_at, video_storage_path) VALUES ($1, $2, $3, 'ok', now(), 'videos/x.mp4')`, [video, idea, slate]);
  await pg.query(`INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, finished_at, picked_audio_id, picked_title, picked_artist) VALUES ($1, $2, 'ok', now(), 'aud-7', 'Song', 'Artist')`, [video, idea]);
  const ready = await publishReadiness(video, { mixOverride: { audioVolume: 100, videoVolume: 100 } });
  assert.ok(ready.ok, ready.ok ? '' : ready.note);
  assert.equal(ready.reel.caption, `${CAPTION}\n\n${CTA}\n\n${READ}\n\n#AI`);

  const [idea28, video28] = ['72900000-0000-4000-8000-000000000005', '72900000-0000-4000-8000-000000000006'];
  await pg.query(`INSERT INTO reels.post_ideas (id) VALUES ($1)`, [idea28]);
  await pg.query(
    `INSERT INTO reels.idea_copy (slate_id, post_idea_id, prompt_version, model, bucket, framework, status, caption, call_to_action, hashtags, working)
     VALUES ($1, $2, 'copy-caption-v28', 'm', 'b', 'f', 'ok', $3, $4, ARRAY['#AI'], $5::jsonb)`,
    [slate, idea28, `${CAPTION}\n\n${OLD_READ}`, CTA, JSON.stringify({ builderRead: OLD_READ })],
  );
  await pg.query(`INSERT INTO reels.video_jobs (id, post_idea_id, slate_id, status, finished_at, video_storage_path) VALUES ($1, $2, $3, 'ok', now(), 'videos/y.mp4')`, [video28, idea28, slate]);
  await pg.query(`INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, finished_at, picked_audio_id, picked_title, picked_artist) VALUES ($1, $2, 'ok', now(), 'aud-8', 'Song', 'Artist')`, [video28, idea28]);
  const v28 = await publishReadiness(video28, { mixOverride: { audioVolume: 100, videoVolume: 100 } });
  assert.ok(v28.ok, v28.ok ? '' : v28.note);
  assert.equal(v28.reel.caption, `${CAPTION}\n\n${CTA}\n\n${OLD_READ}\n\n#AI`);
});

test('the publishReadiness test leaves no test pool behind', () => {
  assert.equal('__outreachHubPool' in globalThis, false);
});

test('a v28 row cannot post its read twice: the body copy is dropped even when spacing differs', () => {
  const spaced = OLD_READ.replace('. Helios', '.\nHelios');
  const posted = fullCaption({ caption: `${CAPTION}\n\n${spaced}`, builderRead: OLD_READ, callToAction: CTA, hashtags: ['#AI'] });
  assert.equal(posted, `${CAPTION}\n\n${CTA}\n\n${OLD_READ}\n\n#AI`);
});

test('emoji, caption cap and staged reveals (v31 wording)', () => {
  assert.match(COPY_SKILL, /At most two emoji, and none is required: usually one leads the caption's first line and one ends the call to action/);
  assert.match(COPY_SKILL, /Never put one in the hashtags/);
  assert.match(COPY_SKILL, /Keep the caption, before the call to action and the hashtags, to about 1,000 to 1,200 characters and at most about 7 short paragraphs\./);
  assert.match(COPY_SKILL, /The caption length cap in the Caption section wins over any bucket caption structure that asks for more/);
  assert.match(COPY_SKILL, /No staged reveal or run-up phrase, such as "Here's the catch", "Here's the thing", "The twist\?" or "Plot twist"/);
  assert.match(COPY_SKILL, /Keep each paragraph to one or two sentences, and cut a secondary fact no part needs/);
  const plan = readFileSync('planning/Trial Reels/BUILD_PLAN.md', 'utf8');
  assert.ok(plan.includes(`\`${COPY_PROMPT_VERSION}\``), 'registry row for the current version');
});
