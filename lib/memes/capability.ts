// Capability note: Memes. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`. The template list is read from the catalog, so it never goes stale.
import type { CapabilityNote } from '@/lib/capabilities/types';
import { TEMPLATE_CATALOG } from '@/lib/memes/catalog';
import { BANNED_TEMPLATES } from '@/lib/memes/gate';

const APPROVED = TEMPLATE_CATALOG.filter((t) => !BANNED_TEMPLATES[t.id]);

const note: CapabilityNote = {
  id: 'memes',
  name: 'Memes',
  paths: ['lib/memes'],
  makes:
    `1080x1350 image memes on ${APPROVED.length} approved classic templates ` +
    `(${APPROVED.map((t) => t.name).join(', ')}), with captions written to a story's ` +
    'turns and companies shown as their logo plus exact name.',
  strongAt: 'Fast, recognisable humour formats; placement rules keep words off faces.',
  weakAt:
    'Only the approved templates, and each rests 90 days after use. No Helios branding. A new ' +
    'or trending format can only be used once its template is added and approved.',
  adaptable: 'The renderer and slot filler work for any captions; the writer expects a news story.',
  runs: 'Last Few Days memes stage on the Social VM; the lab runs locally.',
  reuse: 'Renderer and filler callable today; the writer is story-shaped.',
  updated: '2026-12-04',
};

export default note;
