// Capability note: Logo bank. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`. The company list is read from the bank itself, so it never goes stale.
import type { CapabilityNote } from '@/lib/capabilities/types';
import { MANUAL_LOGOS } from '@/lib/social-hub/logo-bank';
import { BUILT_LOGOS } from '@/lib/social-hub/logo-bank.generated';

const names = [
  ...BUILT_LOGOS.filter((l) => l.status === 'ok').map((l) => l.name),
  ...MANUAL_LOGOS.map((l) => l.name),
];
const missing = BUILT_LOGOS.filter((l) => l.status === 'missing').map((l) => l.name);

const note: CapabilityNote = {
  id: 'logo-bank',
  name: 'Logo bank',
  paths: [
    'lib/social-hub/logo-bank.ts',
    'lib/social-hub/logo-bank.generated.ts',
    'scripts/social_logo_bank.ts',
    'lib/social/render/assets/logos',
  ],
  makes:
    `Clean, badge-ready official logos for ${names.length} companies: ${names.join(', ')}. ` +
    'Each sits on a light or dark plate chosen from the logo’s own brightness.',
  strongAt: 'Exact official logos, never recoloured or cropped, from a free lookup.',
  weakAt:
    'Only the companies listed' +
    (missing.length ? ` (${missing.join(', ')} could not be fetched)` : '') +
    '. Adding one means running the bank script on a verified Wikidata entry. The verified ' +
    'photo finder can fetch other companies’ logos from Wikidata one at a time.',
  adaptable: 'Logos drop into any slide, meme, frame or video.',
  runs: 'Static files in the repo; no API call.',
  reuse: 'Callable today (logoFor); memes, Real Case and AI Drama already use it.',
  updated: '2026-12-04',
};

export default note;
