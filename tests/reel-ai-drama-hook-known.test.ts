// Offline tests for the hook's names rule (Lucas, 2026-12-18): the opening names and prints only people the viewer already
// knows; anyone else is shown by their role. No network, no model.
import assert from 'node:assert/strict';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import { hookLimit } from '../lib/reel-ai-drama/checks/first-viewer';
import { hookOptions, resolveHook, withKnown } from '../lib/reel-ai-drama/hooks/eligibility';
import type { Asset, FactSheet, VisualsInventory, WriterDraft } from '../lib/reel-ai-drama/types';
import { scriptWarnings } from '../lib/reel-ai-drama/writing/validate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = hookPlan as any;
const LINE = "The chipmaker's boss turned down $44 million and walked away that night.";
const WORDS = LINE.split(' ').map((text, i) => ({ text, start: i * 0.32, end: i * 0.32 + 0.28 }));

let serial = 0;
function person(name: string): Asset {
  serial += 1;
  return {
    id: `V${serial}`, kind: 'person_photo', file: `assets/media/V${serial}.jpg`, url: null, source_page: null, credit: '', license: null,
    shows: 'A person speaking on a stage.', people: [name], qids: [], place: null, date_taken: null, date_confidence: 'unknown',
    width: 2000, height: 1500, phash: `p${serial}`, character_image: false, made: false, upscaled: false, flags: ['identity:verified'],
    face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, made_kind: null, regions: { sharp_width_px: 2400, phash: `p${serial}` } as never,
  } as Asset;
}
const inv = (assets: Asset[]): VisualsInventory => ({ assets, usable_count: assets.length, counts: {}, kill: null, usd: 0 });
const mediaOf = (assets: Asset[]) => Object.fromEntries(assets.map((a) => [a.id, a]));
const plan = (choice: unknown, assets: Asset[]) => P.planHook(choice, { media: mediaOf(assets), words: WORDS, duration: 5.2, cueAt });

test('a person marked known: false prints their role where the name would be, once', () => {
  const a = person('Hector Ruiz');
  const choice = { id: 'decrypt', beats: [{ asset: a.id, on: "chipmaker's boss", known: false }], charged: 'million', labels: [{ text: "chipmaker's boss", on: "chipmaker's boss", for: a.id }] };
  const p = plan(choice, [a]);
  assert.equal(p.name, "CHIPMAKER'S BOSS");
  assert.equal(p.role, '');
});

test('a person marked known: false with no role prints nothing; a beat without the flag keeps its name', () => {
  const a = person('Hector Ruiz');
  assert.equal(plan({ id: 'decrypt', beats: [{ asset: a.id, on: 'boss', known: false }], charged: 'million' }, [a]).name, '');
  assert.equal(plan({ id: 'decrypt', beats: [{ asset: a.id, on: 'boss' }], charged: 'million' }, [a]).name, 'HECTOR RUIZ');
  assert.equal(plan({ id: 'decrypt', beats: [{ asset: a.id, on: 'boss', known: true }], charged: 'million' }, [a]).name, 'HECTOR RUIZ');
});

test('a short name keeps a role whole and a known person to their family name', () => {
  const [a, b] = [person('Ada Lovelace'), person('Hector Ruiz')];
  const choice = {
    id: 'versus',
    beats: [{ asset: a.id, on: 'The', known: true }, { asset: b.id, on: "chipmaker's boss", known: false }],
    charged: 'million',
    labels: [{ text: "chipmaker's boss", on: "chipmaker's boss", for: b.id }],
  };
  const p = plan(choice, [a, b]);
  assert.equal(p.left.name, 'LOVELACE');
  assert.equal(p.right.name, "CHIPMAKER'S BOSS");
  assert.equal(P.shortName({ people: ['Hector Ruiz'], shown_as: "chipmaker's boss" }), "CHIPMAKER'S BOSS");
});

test('resolveHook carries the known marks and flags an opening on an unknown face', () => {
  const a = person('Hector Ruiz');
  const v = inv([a]);
  const out = resolveHook(
    { id: 'interrogation', beats: [{ asset: a.id, on: "chipmaker's boss", known: false }], charged: 'million', labels: [{ text: "chipmaker's boss", on: "chipmaker's boss", for: a.id }] },
    hookOptions(v, [], LINE),
    { inventory: v, sources: [], words: LINE },
  );
  assert.equal(out?.beats[0]?.known, false);
  assert.ok(out?.flags?.some((f) => /a face the viewer wouldn't know/.test(f)));
  assert.equal(out?.labels?.[0]?.text, "chipmaker's boss");
});

test('withKnown leaves unmarked beats unflagged and quiet', () => {
  const a = person('Hector Ruiz');
  const flags: string[] = [];
  const out = withKnown([{ asset: a.id, on: 'boss' }], [{ asset: a.id, on: 'boss' }], new Map([[a.id, a]]), flags);
  assert.equal('known' in out[0]!, false);
  assert.deepEqual(flags, []);
});

test('the first line naming someone a viewer would have to learn is a soft warning (must 1)', () => {
  const cast = [{ name: 'Hector Ruiz', role: "the chipmaker's boss", kind: 'person', player_id: null, widely_known: false }] as unknown as FactSheet['cast'];
  const draft = (l1: string) => ({ rungs: [{ id: 'R1', purpose: 'hook', lines: [{ id: 'L1', text: l1 }, { id: 'L2', text: 'Hector Ruiz ran it then.' }] }] }) as unknown as WriterDraft;
  assert.ok(scriptWarnings(draft('Hector Ruiz turned down $44 million that night.'), { cast }).some((w) => /^L1 names Hector Ruiz/.test(w)));
  assert.ok(!scriptWarnings(draft("The chipmaker's boss turned down $44 million that night."), { cast }).some((w) => /^L1 names/.test(w)));
});

test('the hook is held to the end of the opening line, never less than the setting', () => {
  assert.equal(hookLimit(1.5, 3.84), 3.84);
  assert.equal(hookLimit(1.5, 1.1), 1.5);
  assert.equal(hookLimit(1.5, null), 1.5);
  assert.equal(hookLimit(1.5), 1.5);
});
