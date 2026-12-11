// Capability note: Cut-outs and drawings. The Wild Card judge and post generator read it at run
// time (lib/capabilities). Keep it true: when a change to the files in `paths` alters what this
// can make, how well, its limits, how far it adapts or where it runs, update this note in the same
// change and set `updated`. The banked people and objects are read from the bank itself.
import fs from 'node:fs';
import path from 'node:path';

import type { CapabilityNote } from '@/lib/capabilities/types';
import { loadCutouts } from '@/lib/real-case/bank';

function banked(): { people: string[]; objects: string[] } {
  try {
    const people = loadCutouts()
      .filter((c) => c.approved)
      .map((c) => c.name);
    const file = path.join(process.cwd(), 'explainers', 'real-case', 'bank', 'objects.json');
    type Obj = { name: string; approved?: boolean };
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { objects: Obj[] } | Obj[];
    const list = Array.isArray(raw) ? raw : raw.objects;
    const objects = [...new Set(list.filter((o) => o.approved !== false).map((o) => o.name))];
    return { people, objects };
  } catch {
    return { people: [], objects: [] };
  }
}

const { people, objects } = banked();

const note: CapabilityNote = {
  id: 'cutouts-and-drawings',
  name: 'Cut-out people and objects, and drawings',
  paths: [
    'lib/real-case/objects',
    'lib/real-case/bank.ts',
    'explainers/real-case/bank',
    'scripts/real_case_cutout_bank.ts',
  ],
  makes:
    'Background-removed cut-outs of real people and objects, and marker-style whiteboard ' +
    'drawings. An approved bank holds ready cut-outs' +
    (people.length ? ` of ${people.length} public figures (${people.join(', ')})` : '') +
    (objects.length ? ` and ${objects.length} objects (${objects.join(', ')})` : '') +
    '. A banked cut-out can move through a scene as that person’s character.',
  strongAt:
    'A tactile collage look: real faces as cut-out characters, objects on a board, a drawing ' +
    'where no clean photo exists. Every banked cut-out was approved by Lucas; unapproved ones are ' +
    'never used.',
  weakAt:
    'A new person needs a clean, openly licensed photo first, and a new cut-out only joins the ' +
    'bank once Lucas approves it. Stock objects come only from CC0, public-domain or CC BY images.',
  adaptable: 'Cut-outs and drawings drop into any frame, slide or collage.',
  runs:
    'Social VM: AI Drama uses the bank and the background removal every night. The old Real ' +
    'Case reel worker, which also traced drawings into draw-on strokes, never went to the VM and ' +
    'was replaced by AI Drama.',
  reuse:
    'Callable today: loadCutouts (lib/real-case/bank.ts) and removeBackground ' +
    '(lib/real-case/objects/cutout.ts); AI Drama already uses both.',
  updated: '2026-12-04',
};

export default note;
