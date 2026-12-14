/** Revisions that do anything: coverage is a test, not a doc (COVERAGE.md, lib/revisions/coverage.ts). Offline. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import { KIT_TOOLS, type KitToolName, type RevisionKit, type ToolImpl } from '@/lib/revisions/kit';
import { KITS } from '@/lib/revisions/kits';
import { createCarouselsKit, type CarouselsKitDeps } from '@/lib/revisions/kits/carousels';
import { realTools, type LazyKit } from '@/lib/revisions/toolbox';
import { kitCoverageGaps } from '@/lib/revisions/registry';
import type { Vertical } from '@/lib/revisions/types';

const impl: ToolImpl<never> = { estimateUsd: () => 0, run: async () => ({ ok: true, summary: '', touched: [], spentUsd: 0 }) };

function fakeKit(vertical: Vertical, tools: readonly KitToolName[]): RevisionKit {
  const none = async () => ({ hard: [], soft: [] });
  return {
    vertical,
    label: vertical,
    stageTags: ['x'],
    guide: { steps: '', design: '', rules: '', fields: '' },
    load: async () => null,
    snapshot: async () => ({ recipe: null, files: [] }),
    restore: async () => {},
    tools: Object.fromEntries(tools.map((t) => [t, impl])),
    factCheck: none,
    typeChecks: none,
    render: async () => ({ files: [], images: [] }),
    view: async () => [],
    unschedule: async () => ({ ok: true, note: '' }),
  };
}

test('every leaf a type has names only known kit tools', () => {
  for (const [v, leaves] of Object.entries(TYPE_LEAVES)) {
    for (const leaf of leaves) {
      assert.ok(LEAF_TOOLS[leaf], `${v}: unknown leaf ${leaf}`);
      for (const t of LEAF_TOOLS[leaf]!) assert.ok((KIT_TOOLS as readonly string[]).includes(t), `${leaf}: ${t} is not a kit tool`);
    }
  }
});

test('every kit in KITS can make every leaf its type has', () => {
  for (const [v, kit] of Object.entries(KITS)) {
    assert.equal(kit!.vertical, v, `KITS.${v} is the ${kit!.vertical} kit`);
    assert.deepEqual(kitCoverageGaps(kit!), [], `${v} kit misses leaves`);
  }
});

test('the coverage check fails a kit that is missing a tool', () => {
  const all = fakeKit('reel_ai_drama', KIT_TOOLS);
  assert.deepEqual(kitCoverageGaps(all), []);
  // AI Drama has voiceover (5.1), which only `voice` makes.
  const noVoice = fakeKit('reel_ai_drama', KIT_TOOLS.filter((t) => t !== 'voice'));
  const gaps = kitCoverageGaps(noVoice);
  assert.ok(gaps.some((g) => g.leaf === '5.1'), JSON.stringify(gaps));
  assert.throws(() => assert.deepEqual(gaps, []));
});

/** The kits in KITS that are built on first use (lazyKit): they declare their tools up front. */
const lazyKits = () => Object.values(KITS).filter((k): k is LazyKit => typeof (k as Partial<LazyKit>).built === 'function');

test('a lazily built kit shows exactly the tools its built kit has, so coverage sees real gaps', async () => {
  const lazy = lazyKits();
  assert.deepEqual(lazy.map((k) => k.vertical).sort(), ['carousels', 'explainers', 'last_few_days', 'reel_ai_drama']);
  for (const kit of lazy) {
    const real = await kit.built();
    assert.deepEqual(realTools(kit), realTools(real), `${kit.vertical}: declared tools = built tools`);
    const reasons = (k: RevisionKit) => Object.fromEntries((KIT_TOOLS as readonly KitToolName[]).filter((t) => k.tools[t]?.notForThisType).map((t) => [t, k.tools[t]!.notForThisType]));
    assert.deepEqual(reasons(kit), reasons(real), `${kit.vertical}: the same own reasons for the tools it lacks`);
    assert.deepEqual(kitCoverageGaps(kit), kitCoverageGaps(real));
  }
});

test('a tool that only says why the type lacks it is not coverage', () => {
  const kit = fakeKit('reel_ai_drama', KIT_TOOLS.filter((t) => t !== 'voice'));
  kit.tools.voice = { ...impl, notForThisType: 'no voice here' } as never;
  assert.ok(kitCoverageGaps(kit).some((g) => g.leaf === '5.1'));
});

test('a fresh lazy kit prices a paid step above $0 on the agent\'s path (ready, then load), and refuses to price before', async () => {
  const kit = createCarouselsKit(new Proxy({} as CarouselsKitDeps, { get: () => undefined }));
  const post = { status: 'review' as const, recipe: { render: { slides: [] }, draft: null, slide_objects: [], caption: '' }, view: { vertical: 'carousels' as const, status: 'review' as const, elements: [] }, files: [] };
  const args = { target: { element: 'slide-2' }, brief: 'shorter' };
  assert.throws(() => kit.tools.write!.estimateUsd(args, post), /not built yet/);
  await kit.ready();
  assert.ok(kit.tools.write!.estimateUsd(args, post) > 0);
  assert.equal(kit.tools.find!.estimateUsd({ target: { element: 'slide-2' } }, post), 0, 'the photo route is free');
  assert.ok(kit.tools.generate!.estimateUsd({ target: { element: 'slide-2' }, kind: 'image', brief: 'x' }, post) > 0, 'a made image is paid');
  for (const live of lazyKits()) {
    await live.ready();
    assert.ok(live.tools.write!.estimateUsd({ target: { element: 'caption' }, brief: 'x' }, post as never) > 0, `${live.vertical} write is priced`);
  }
});
