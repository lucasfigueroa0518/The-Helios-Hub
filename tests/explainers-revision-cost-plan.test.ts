/**
 * Live 2026-12-13, revision message b9574980: one changed line on scene 04 plus the shows and shots of scenes 04, 05
 * and 07 was quoted "about $81.05 more". The code then priced every `set` alone at a quarter of the $54 cap ($13.50),
 * so each field of the same scene was another full scene render. HEAD prices one `cost` call as one plan (CostPlan):
 * a scene is rebuilt once however many of its fields change, at the job's real spend per scene, plus the one line
 * to record. This test replays the message's exact steps (paths only, no values, as the agent sent them) on a
 * seven-frame Explainer whose production really cost $23.30. Offline: the kit's stubs only.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import type { CostPlan, KitCtx, LoadedPost } from '@/lib/revisions/kit';
import { EXPLAINERS_ESTIMATES, explainersSceneUsd } from '@/lib/revisions/kits/explainers';
import type { VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';

import { fixture, JOB, REFS, words } from './fixtures/revisions/kits/explainers';

const FRAMES: [number, string, string][] = [
  [2, '02-define', 'Grounding is when an AI bases its answer on sources it is given with your question.'],
  [3, '03-handoff', 'Here is how it works.'],
  [4, '04-analogy', 'Planning a park weekend, you ask Perplexity if you need to book ahead.'],
  [5, '05-payoff', 'Link 1 points back to the page it was given.'],
  [6, '06-example', 'A class notes page says the quiz is on Friday.'],
  [7, '07-tie', 'With a grounded answer, open the source.'],
  [8, '08-close', 'Follow for one AI idea a day.'],
];
const STORYBOARD = `---\nterm: grounding\n---\n\n${FRAMES.map(([n, id, line]) => `## Frame ${n} — ${id.slice(3)}\n\n- duration: 6s\n- src: compositions/frames/${id}.html\n- voiceover: "${line}"\n- scene: frame ${n} as built\n`).join('\n')}`;
const SCRIPT = `# SCRIPT\n\n${FRAMES.map(([n, id, line]) => `## Line ${n} — ${id.slice(3)} (Frame ${n})\n\n    ${line}\n`).join('\n')}`;
const META = { bgm: { path: 'assets/bgm/track.mp3', volume: 0.16 }, voices: FRAMES.map(([n, , line]) => ({ frame: n, path: `assets/voice/0${n}.wav`, duration_s: 5, words: words(line) })) };

/** The message's cost call, step for step (seq 11 of its tool log). */
const STEPS: { tool: string; args: Record<string, unknown> }[] = [
  { tool: 'set', args: { path: 'scenes/04-analogy/lines/v-04-analogy/text' } },
  { tool: 'set', args: { path: 'scenes/04-analogy/shows' } },
  { tool: 'set', args: { path: 'scenes/04-analogy/shots' } },
  { tool: 'set', args: { path: 'scenes/05-payoff/shows' } },
  { tool: 'set', args: { path: 'scenes/05-payoff/shots' } },
  { tool: 'set', args: { path: 'scenes/07-tie/shows' } },
  { tool: 'set', args: { path: 'scenes/07-tie/shots' } },
  { tool: 'render', args: {} },
];

async function grounding(): Promise<{ post: LoadedPost; kit: Awaited<ReturnType<typeof fixture>>['kit']; ctx: KitCtx }> {
  const fx = await fixture({ spendUsd: 23.299173 });
  await fx.db.query(`UPDATE explainers.jobs SET spend_cap_usd = 54 WHERE id = $1`, [JOB]);
  await fx.db.query(`UPDATE explainers.artifacts SET content = $2 WHERE job_id = $1 AND kind = 'storyboard'`, [JOB, STORYBOARD]);
  fs.writeFileSync(path.join(fx.dir, 'STORYBOARD.md'), STORYBOARD);
  fs.writeFileSync(path.join(fx.dir, 'SCRIPT.md'), SCRIPT);
  fs.writeFileSync(path.join(fx.dir, 'audio_meta.json'), JSON.stringify(META, null, 2));
  const post = await fx.kit.load(fx.q, REFS);
  assert.ok(post, 'the post loads');
  return { post, kit: fx.kit, ctx: { q: fx.q, refs: REFS, post, meter: createCostMeter(2), attachments: [], now: () => new Date('2026-12-13T19:27:38Z') } };
}

/** What the agent's `cost` sums for kit steps: one plan for the whole list (agent.ts costTool / estimateOf). */
function planUsd(kit: Awaited<ReturnType<typeof fixture>>['kit'], post: LoadedPost, steps: typeof STEPS): number[] {
  const plan: CostPlan = {};
  return steps.map((s) => {
    const impl = (kit.tools as Record<string, { estimateUsd(a: unknown, p: LoadedPost, plan?: CostPlan): number } | undefined>)[s.tool];
    return impl ? impl.estimateUsd(s.args, post, plan) : 0;
  });
}

test('b9574980: the message’s exact steps price three scene renders and one line, not six scenes at $13.50', async () => {
  const { post, kit } = await grounding();
  const r = post.recipe as VideoRecipe;
  assert.deepEqual(r.scenes.map((s) => s.id), FRAMES.map(([, id]) => id));
  const scene = explainersSceneUsd(54, 23.299173, 7);
  assert.equal(scene, 3.33, 'the $23.30 production over its 7 scenes');

  const each = planUsd(kit, post, STEPS);
  assert.deepEqual(
    each,
    [EXPLAINERS_ESTIMATES.voicePerLine, scene, 0, scene, 0, scene, 0, 0],
    'the line: one recording; each scene: one rebuild at its first field, nothing more for its second; render itself: nothing',
  );
  const total = Math.round(each.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(total, 10.04, '3 scenes × $3.33 + $0.05 for the line (fact and before/after checks are added by the agent)');
  assert.ok(total < 81.05 / 8, `HEAD's quote ${total} is a re-render of three scenes, not ${81.05}`);
});

test('b9574980: the same steps in another order, or a step repeated, still count each scene once', async () => {
  const { post, kit } = await grounding();
  const shuffled = [STEPS[6]!, STEPS[1]!, STEPS[4]!, STEPS[0]!, STEPS[2]!, STEPS[3]!, STEPS[5]!, STEPS[1]!];
  const total = Math.round(planUsd(kit, post, shuffled).reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(total, 10.04);
});

test('b9574980: a step priced alone (the per-step check before set runs) is still one scene, never the whole video', async () => {
  const { post, kit } = await grounding();
  const set = kit.tools.set!;
  assert.equal(set.estimateUsd({ path: 'scenes/04-analogy/shows', value: 'x' }, post), 3.33);
  assert.equal(set.estimateUsd({ path: 'scenes/04-analogy/lines/v-04-analogy/text', value: 'x' }, post), EXPLAINERS_ESTIMATES.voicePerLine);
  assert.equal(set.estimateUsd({ path: 'mix/music_db', value: 6 }, post), 0, 'the music level is free');
});
