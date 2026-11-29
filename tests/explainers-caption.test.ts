import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAPTION_MAX_CHARS,
  parseCaption,
  reviewCaption,
  stripEpisodePrefix,
  composeExplainerCaption,
  LESSON_RULES,
} from '@/lib/explainers/caption';
import { CAPTION_WRITER_MAX_CHARS, LEAD_INS, SCREENSHOT_LINES, TEACH_MAX_CHARS, TEACH_MIN_CHARS } from '@/lib/explainers/caption-format';
import { nextPublishedEpisode, queuePublish } from '@/lib/explainers/publish/publish';
import { saveFeedback } from '@/lib/explainers/repository';
import { heliosLine, heliosLines, longestHeliosLine } from '@/lib/social/captions/helios-line';
import { readHeliosVoice } from '@/lib/social/voice/voice';

import { scratchExplainersDb } from './explainers-pglite';

/** v14 shape: the writer's hook and paragraphs, then hashtags. Code adds the Helios line before the hashtags. */
const CONTEXT_WINDOW = `Your long chat with AI forgot how it started. It fell off the desk.

A context window is the text a language model can see at once, measured in tokens. Think of a desk that only holds so much paper. Once the pile is taller than the desk, the oldest pages slide off the edge.

The reel's example is a 1,000-token window and a 1,200-token chat. The first 200 tokens of that chat are no longer in view. That is why a long thread starts answering as if the opening never happened.

#contextwindow #tokens #ai`;

test('the context-window caption passes the post rules', () => {
  const text = parseCaption(CONTEXT_WINDOW);
  assert.equal(text, CONTEXT_WINDOW);
  assert.equal(text.split('\n')[0], 'Your long chat with AI forgot how it started. It fell off the desk.');
  assert.ok(!/^AI Brain Break|^AI 101 Episode/i.test(text));
});

test('a caption is rejected when the hook, length, or tags are wrong', () => {
  const base = CONTEXT_WINDOW;
  assert.throws(() => parseCaption(`AI Brain Break Episode 1:\n\n${'x'.repeat(130)}\n\n${base}`), /125/);
  assert.throws(() => parseCaption(base.replace('#ai', '')), /3 to 5/);
  assert.throws(() => parseCaption(`${base} #extra #tags #too #many`), /3 to 5/);
  assert.throws(() => parseCaption(`${base} 🔥`), /no emoji in the hashtags/);
  assert.throws(() => parseCaption(base.replace('that chat', 'https://example.com')), /URL/);
  assert.throws(() => parseCaption('A short hook.\n\nToo thin.\n\n#a #b #c'), /at least 120/);
});

test('v14 minimums: a 120-character body with a hook and one paragraph passes; one paragraph alone does not', () => {
  const hook = 'Your long chat with AI forgot how it started.';
  const para = 'The oldest messages slid out of the window the model can see, so it answers as if they never existed.';
  const caption = `${hook}\n\n${para}\n\n#contextwindow #tokens #ai`;
  assert.ok(`${hook}\n\n${para}`.length >= 120 && `${hook}\n\n${para}`.length < 200);
  assert.equal(parseCaption(caption), caption);
  assert.throws(() => parseCaption(`${hook} ${para}\n\n#contextwindow #tokens #ai`), /hook and at least one paragraph/);
});

test('parseCaption passes a composed v15 caption', () => {
  const composed = composeExplainerCaption(TEACH_TEXT, 'job-1');
  assert.equal(parseCaption(composed), composed);
});

test('an older caption has its episode line stripped; the review drawer shows it as it posts', () => {
  const old = `AI BRAIN BREAK - EPISODE 4:\n\n${CONTEXT_WINDOW}`;
  assert.equal(stripEpisodePrefix(old), CONTEXT_WINDOW);
  assert.equal(stripEpisodePrefix('AI 101 Episode 7: APIs'), 'APIs');
  assert.equal(reviewCaption(old), CONTEXT_WINDOW);
});

/** v15 writer text: its part of the viewer's prompt, then hashtags. */
const TEACH_TEXT = `Teach me how a context window works, then tokens and long-term memory in chat apps.
For the context window, let me type into a chat and watch the oldest lines slide out of view as it fills.
For tokens, let me paste a sentence and see it split into pieces, each with a count.
For memory, show me a note the app saves outside the window and brings back later.
The quiz should test whether I think the model remembers everything I ever said.

#contextwindow #tokens #ai`;

test('composeExplainerCaption: lead-in, screenshot line, the prompt with its fixed rules, the Helios line, then hashtags', () => {
  const out = composeExplainerCaption(TEACH_TEXT, 'job-1');
  const parts = out.split('\n\n');
  assert.ok(LEAD_INS.includes(parts[0]!), parts[0]);
  assert.ok(SCREENSHOT_LINES.includes(parts[1]!), parts[1]);
  assert.equal(parts[2], TEACH_TEXT.slice(0, TEACH_TEXT.indexOf('#contextwindow')).trim());
  assert.equal(parts[3], LESSON_RULES);
  assert.equal(parts[4], heliosLine('explainers', 'job-1'));
  assert.ok(heliosLines('explainers').includes(parts[4]!));
  assert.equal(parts[5], '#contextwindow #tokens #ai');
  assert.equal(composeExplainerCaption(TEACH_TEXT, 'job-1'), out, 'the same job always gets the same blocks');
});

test('composeExplainerCaption is idempotent, whatever the seed, and drops an old episode line', () => {
  const once = composeExplainerCaption(TEACH_TEXT, 'job-1');
  assert.equal(composeExplainerCaption(once, 'job-1'), once);
  assert.equal(composeExplainerCaption(once, 'another-job'), once, 'a composed caption keeps its blocks');
  assert.equal(composeExplainerCaption(`AI 101 Episode 3:\n\n${TEACH_TEXT}`, 'job-1'), once);
});

test('the seeded blocks spread across jobs', () => {
  const leads = new Set(Array.from({ length: 60 }, (_, i) => composeExplainerCaption(TEACH_TEXT, `job-${i}`).split('\n\n')[0]));
  const shots = new Set(Array.from({ length: 60 }, (_, i) => composeExplainerCaption(TEACH_TEXT, `job-${i}`).split('\n\n')[1]));
  assert.equal(leads.size, LEAD_INS.length);
  assert.equal(shots.size, SCREENSHOT_LINES.length);
});

test('the writer budget leaves room for every block, so a full-length writer text still fits', () => {
  const tags = '#a #b #c';
  const text = `${'x'.repeat(CAPTION_WRITER_MAX_CHARS - tags.length - 2)}\n\n${tags}`;
  assert.ok(composeExplainerCaption(text, 'x').length <= CAPTION_MAX_CHARS);
  assert.ok(TEACH_MAX_CHARS + 60 <= CAPTION_WRITER_MAX_CHARS);
  assert.ok(longestHeliosLine('explainers').length > 0);
});

test('episode numbers count published explainers, not finished renders', async () => {
  const { db } = await scratchExplainersDb();
  assert.equal(await nextPublishedEpisode(db), 1);

  const { rows: t } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status) VALUES ('Context window', 'manual', 'rendered') RETURNING id`,
  );
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at)
     VALUES ($1, 'ok', 'click', 'development', 5, 'm', 'm', now()) RETURNING id`,
    [t[0]!.id],
  );
  const jobId = j[0]!.id;
  await db.query(
    `INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location)
     VALUES ($1, 'video', $2, 5000000, 'bucket')`,
    [jobId, `jobs/${jobId}/video.mp4`],
  );
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'post_caption', $2)`, [jobId, CONTEXT_WINDOW]);
  await saveFeedback(db, { jobId, verdict: 'approved', tags: [] });

  const queued = await queuePublish(db, jobId, 'approve');
  assert.equal(queued.queued, true);
  assert.equal(await nextPublishedEpisode(db), 1, 'queued is not published');

  await db.query(`UPDATE social_hub.publish_attempts SET status = 'published', media_id = 'm1', finished_at = now() WHERE vertical = 'explainers'`);
  assert.equal(await nextPublishedEpisode(db), 2);

  // Archived on Instagram (gone from the account's media list): it no longer counts, and an
  // unarchived post counts again (Lucas, 2026-10-13).
  const since: Date[] = [];
  const profile = (ids: string[]) => ({ liveMediaIds: async (d: Date) => (since.push(d), new Set(ids)) });
  assert.equal(await nextPublishedEpisode(db, profile([])), 1, 'archived: the series restarts');
  assert.equal(await nextPublishedEpisode(db, profile(['m1', 'other'])), 2, 'still on the profile');
  assert.ok(since[0].getTime() < Date.now() - 23 * 60 * 60 * 1000, 'the read reaches back past the oldest post');
  // A failed read never resets the series.
  assert.equal(await nextPublishedEpisode(db, { liveMediaIds: async () => { throw new Error('Meta returned 500'); } }), 2);
  assert.equal(await nextPublishedEpisode(db, {}), 2, 'no read: every published explainer counts');
});

test('the post caption never says "critter" (explainer-caption-v7, EX3-121)', async () => {
  const { CAPTION_INSTRUCTIONS, checkNoCritter } = await import('@/lib/explainers/caption');
  assert.match(CAPTION_INSTRUCTIONS, /never call it a "critter"/);
  assert.throws(() => checkNoCritter('The hungry critter plates one slice.'), /says "critter"/);
  assert.throws(() => checkNoCritter('Two Critters wait.'), /Critters/);
  assert.doesNotThrow(() => checkNoCritter('The searcher plates one slice.'));
});

test('caption v15: the shared voice then high-altitude instructions; the writer returns teach and hashtags only', async () => {
  const { CAPTION_INSTRUCTIONS, CAPTION_VERSION, captionParams, captionSystem, writeExplainerCaption, CaptionError } = await import('@/lib/explainers/caption');
  assert.equal(CAPTION_VERSION, 'explainer-caption-v15');
  assert.equal(captionSystem(), `${readHeliosVoice()}\n\n# This caption\n\n${CAPTION_INSTRUCTIONS}\n\nVersion: ${CAPTION_VERSION}`);
  assert.match(CAPTION_INSTRUCTIONS, /first reply is an interactive lesson/);
  assert.match(CAPTION_INSTRUCTIONS, /Leave to code what code owns/);
  assert.match(CAPTION_INSTRUCTIONS, new RegExp(`between ${TEACH_MIN_CHARS} and ${TEACH_MAX_CHARS} characters`));
  assert.doesNotMatch(CAPTION_INSTRUCTIONS, /Helios line|industr|save this|episode/i);
  assert.ok(!CAPTION_INSTRUCTIONS.includes(LESSON_RULES), 'the fixed rules live in code only');
  const facts = { title: 'T', scope: 'S', analogy: 'A', storyboard: 'BOARD', script: 'The final words.', source: 'SRC' };
  const params = captionParams(facts, 'm', { retryReason: 'Too thin.' });
  const system = params.system as Array<{ text: string; cache_control?: unknown }>;
  assert.ok(system[0]!.cache_control, 'the system prefix carries the cache breakpoint');
  assert.equal(system[0]!.text, captionSystem());
  const user = String(params.messages[0]!.content);
  assert.match(user, /The final words\./);
  assert.match(user, /rejected: Too thin\./);
  assert.doesNotMatch(user, /BOARD|SRC|Analogy:|Scope:/);
  const teach = TEACH_TEXT.slice(0, TEACH_TEXT.indexOf('#')).trim();
  const reply = (body: unknown) => ({ messages: { create: async () => ({ content: [{ type: 'text', text: JSON.stringify(body) }], usage: { input_tokens: 1, output_tokens: 1 }, model: 'm', stop_reason: 'end_turn' }) } }) as never;
  const ok = await writeExplainerCaption(facts, 'm', { client: reply({ teach, hashtags: ['contextwindow', '#tokens', '#ai'] }) });
  assert.equal(ok.text, `${teach}\n\n#contextwindow #tokens #ai`);
  const rejects = async (body: unknown, why: RegExp) =>
    assert.rejects(writeExplainerCaption(facts, 'm', { client: reply(body) }), (e: unknown) => e instanceof CaptionError && why.test(e.message));
  await rejects({ teach: `At Helios, ${teach}`, hashtags: ['#a', '#b', '#c'] }, /names Helios/);
  await rejects({ teach: `${teach} See https://example.com`, hashtags: ['#a', '#b', '#c'] }, /link/);
  await rejects({ teach: 'Too short.', hashtags: ['#a', '#b', '#c'] }, /characters/);
  await rejects({ teach: 'x '.repeat(TEACH_MAX_CHARS), hashtags: ['#a', '#b', '#c'] }, /characters/);
  await rejects({ teach, hashtags: ['#a'] }, /3 to 5 hashtags/);
  await rejects({ teach: `${teach} #ai`, hashtags: ['#a', '#b', '#c'] }, /hashtag/);
});
