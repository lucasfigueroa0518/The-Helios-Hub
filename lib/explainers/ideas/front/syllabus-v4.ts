// Production copy of explainers/lab/syllabus-v4.ts, promoted verbatim 2026-12-02 (Lucas approved renders made this way); do not reword.
// Syllabus v4 in the lab (Lucas approved the plan, 2026-12-01): production v3 with the level and unit names taken from
// the viewer's side, the order moved for theme brief v6's audience, the topic audit's cuts and bring-backs, and the new
// areas (Lucas, 2026-12-01: "Using AI well is a HUGE ONE"; data and privacy; scams, games, feeds and attention,
// everyday connectivity and what AI costs "later in the syllabus"). Production syllabus.ts is untouched until the lab
// approves. Run directly to validate and print a summary.
import { SYLLABUS, type SyllabusLevel, type SyllabusTopic, type SyllabusUnit } from '@/lib/explainers/ideas/syllabus';

const LEVEL_RENAME: Record<string, { name: string; goal?: string }> = {
  'Building with AI': { name: 'Inside the apps you use', goal: 'Know the code behind the apps you use, how a model is given knowledge, and how it is shaped.' },
  'AI agents': { name: 'AI agents', goal: 'Know how an agent works, what keeps it running, and what makes one go right or wrong.' },
};
const UNIT_RENAME: Record<string, string> = {
  'The code under an AI app': 'The code behind every app',
  'What agents run on': 'What keeps agents running',
  'Building agents well': 'When agents go right and wrong',
  'Running software': 'Where software runs',
};
export const CUTS = ['unit test', 'structured output', 'chunking', 'reranking', 'agent tracing', 'serverless', 'two-factor authentication'];
// Bring-backs from the v3 cuts: [unit, after term, topic].
export const BACK: [string, string, SyllabusTopic][] = [
  ['The code under an AI app', 'API', { term: 'API key', kind: 'cs', requires: ['API'] }],
  ['The internet', '', { term: 'IP address', kind: 'cs', requires: [] }],
  ['Running software', 'cloud computing', { term: 'data center', kind: 'cs', requires: ['cloud computing'] }],
  ['Bits and chips', 'transistor', { term: "Moore's law", kind: 'cs', requires: ['transistor'] }],
  ['How a model learns', 'model weights', { term: 'open-weight model', kind: 'ai', requires: ['model weights'] }],
];
// Existing topics that move to another unit: term -> [unit, after term ('' = end)].
const MOVES: Record<string, [string, string]> = { 'prompt caching': ['Fast answers', ''] };

const v3 = new Map<string, SyllabusTopic>();
for (const l of SYLLABUS) for (const u of l.units) for (const t of u.topics) v3.set(t.term, t);
const taken = new Set<string>(Object.keys(MOVES));
/** A v3 topic moved into a new unit, with its akas and prerequisites. */
const take = (term: string) => { const t = v3.get(term); if (!t) throw new Error(`no v3 topic ${term}`); taken.add(term); return t; };
const ai = (term: string, requires: string[] = []): SyllabusTopic => ({ term, kind: 'ai', requires });
const cs = (term: string, requires: string[] = []): SyllabusTopic => ({ term, kind: 'cs', requires });
const unit = (id: string, name: string, topics: SyllabusTopic[]): SyllabusUnit => ({ id, name, topics });

export const NEW_LEVELS: Record<string, Omit<SyllabusLevel, 'level'>> = {
  using: {
    name: 'Using AI well',
    goal: 'Get better answers from AI, know when to trust them, and get the most from the AI features you already have.',
    units: [
      // The "everybody knows" audit (Lucas, 2026-12-01) cut voice mode, AI summarization, AI image editing, AI tutor,
      // AI coding assistant, AI search engine, AI personalization and custom instructions; context engineering and
      // sycophancy moved in, deep research is new.
      // Grown (Lucas, 2026-12-01: "All of them can go in"): 10 new topics, context rot moved in from agents.
      unit('better-answers', 'Getting better answers', [take('prompt engineering'), take('few-shot prompting'), take('chain-of-thought'), ai('role prompting', ['prompt engineering']), ai('prompt chaining', ['prompt engineering']), ai('negative prompting', ['prompt engineering']), ai('self-consistency'), ai('flipped interaction', ['prompt engineering']), ai('meta-prompting', ['prompt engineering'])]),
      unit('when-to-trust', 'Knowing when to trust it', [ai('grounding'), ai('AI detector'), take('sycophancy'), ai('lost in the middle'), take('context rot'), ai('AI calibration')]),
      unit('working-with-ai', 'Working with AI', [ai('vibe coding'), take('context engineering'), ai('deep research'), ai('model routing'), ai('projects and files')]),
      unit('making-images', 'Making images with AI', [ai('random seed'), ai('image-to-image')]),
    ],
  },
  privacy: {
    name: 'Your data and privacy',
    goal: 'Know how apps and sites follow what you do, where your data goes, and what it is used for.',
    units: [
      unit('how-tracked', "How you're tracked", [take('browser cookie'), cs('tracking pixel'), cs('browser fingerprinting'), cs('metadata')]),
      unit('where-data-goes', 'Where your data goes', [ai('ad targeting'), cs('data broker'), cs('web scraping'), cs('data anonymization')]),
    ],
  },
  wider: {
    name: 'Tech in the rest of your life',
    goal: 'See the tech behind the scams, games, feeds, connections and AI bills people meet every day.',
    units: [
      unit('scams', 'Scams and staying safe', [cs('social engineering'), cs('passkey'), cs('VPN'), cs('SIM swapping')]),
      unit('games', 'Games', [cs('pathfinding'), cs('procedural generation'), cs('ray tracing'), ai('frame generation'), cs('skill-based matchmaking'), cs('physics engine')]),
      unit('feeds-attention', 'Feeds and attention', [cs('A/B testing'), ai('engagement optimization'), ai('filter bubble'), cs('dark pattern'), cs('infinite scroll')]),
      unit('connectivity', 'Everyday connectivity', [cs('Wi-Fi'), cs('Bluetooth'), cs('5G'), cs('NFC'), cs('adaptive bitrate streaming')]),
      unit('ai-costs', 'What AI costs', [ai('inference cost'), ai('AI energy use'), ai('small language model')]),
    ],
  },
};
// v3 level numbers and the new levels, in the new order.
const ORDER: (number | string)[] = [1, 'using', 5, 6, 'privacy', 2, 3, 4, 7, 8, 'wider'];

export const SYLLABUS_V4: SyllabusLevel[] = ORDER.map((o, i) => {
  if (typeof o === 'string') return { level: i + 1, ...NEW_LEVELS[o] };
  const l = SYLLABUS.find((x) => x.level === o)!;
  const r = LEVEL_RENAME[l.name];
  return {
    level: i + 1,
    name: r?.name ?? l.name,
    goal: r?.goal ?? l.goal,
    units: l.units
      .map((u) => {
        const topics = u.topics.filter((t) => !CUTS.includes(t.term) && !taken.has(t.term));
        for (const [un, after, t] of BACK) if (un === u.name) topics.splice(after ? topics.findIndex((x) => x.term === after) + 1 : 0, 0, t);
        for (const [term, [un, after]] of Object.entries(MOVES)) if (un === u.name) topics.splice(after ? topics.findIndex((x) => x.term === after) + 1 : topics.length, 0, v3.get(term)!);
        return { ...u, name: UNIT_RENAME[u.name] ?? u.name, topics };
      })
      .filter((u) => u.topics.length > 0),
  };
});

// Growth (Lucas, 2026-12-01: "EXPAND the syllabus further ... while maintaining the same level of quality"; "more CS
// topics ... a 50% cap"). The hand-audited keeps in planning/Explainer Reels/syllabus-v4-growth.md, appended to their
// unit (by its final name).
export const GROW: Record<string, SyllabusTopic[]> = {
  'How a model learns': [ai('transfer learning', ['model training']), ai('self-supervised learning', ['training data']), ai('data labeling', ['training data']), ai('latent space', ['neural network'])],
  'How AI sees, hears and makes': [ai('image segmentation', ['image classification']), ai('pose estimation', ['object detection']), ai('speaker diarization', ['speech recognition'])],
  'Getting better answers': [ai('self-critique', ['prompt engineering'])],
  'Making images with AI': [ai('guidance scale', ['random seed']), ai('style transfer')],
  'Feeds, search and prices': [cs('search index'), cs('real-time bidding'), ai('credit scoring'), ai('content moderation')],
  'In your phone': [cs('touchscreen'), cs('accelerometer'), cs('push notification'), cs('lidar')],
  'How AI goes wrong': [ai('data poisoning'), ai('adversarial example'), ai('shortcut learning')],
  'Testing AI': [ai('Turing test')],
  'Keeping AI honest and private': [ai('machine unlearning')],
  "How you're tracked": [cs('incognito mode', ['browser cookie']), cs('advertising ID'), cs('geofencing')],
  'Where your data goes': [cs('shadow profile', ['data broker'])],
  'The code behind every app': [cs('open source'), cs('software dependency')],
  'Bits and chips': [cs('clock speed', ['CPU']), cs('floating point', ['binary']), cs('integer overflow', ['binary']), cs('sample rate')],
  'Where software runs': [cs('single point of failure')],
  'The internet': [cs('bandwidth', ['latency']), cs('submarine cable'), cs('peer-to-peer')],
  'Keeping it safe': [cs('brute-force attack', ['password hashing']), cs('ransomware', ['encryption']), cs('zero-day'), cs('DDoS attack'), cs('CAPTCHA')],
  'Classic algorithms': [cs('pseudorandom number generator'), cs('error correction code')],
  'Limits of computing': [cs('traveling salesman problem')],
  'Research frontiers': [ai('imitation learning'), ai('protein folding'), cs('brain-computer interface')],
  'Scams and staying safe': [cs('caller ID spoofing'), cs('credential stuffing'), cs('typosquatting'), cs('man-in-the-middle attack')],
  Games: [cs('hitbox'), cs('lag compensation'), cs('anti-cheat'), cs('frame rate')],
  'Feeds and attention': [ai('social bot')],
  'Everyday connectivity': [cs('fiber optics'), cs('satellite internet'), cs('cellular network')],
  'What AI costs': [ai('AI training cost', ['inference cost'])],
};
export const GROWN: string[] = Object.values(GROW).flat().map((t) => t.term);
{
  const names = new Set(SYLLABUS_V4.flatMap((l) => l.units.map((u) => u.name)));
  for (const n of Object.keys(GROW)) if (!names.has(n)) throw new Error(`GROW names no unit ${n}`);
  for (const l of SYLLABUS_V4) for (const u of l.units) if (GROW[u.name]) (u as unknown as { topics: SyllabusTopic[] }).topics = [...u.topics, ...GROW[u.name]];
}

// requires only sets the order. A prerequisite the new order puts later (or a cut topic) is dropped, never moved.
export const DROPPED_REQUIRES: string[] = [];
{
  const seen = new Set<string>();
  for (const l of SYLLABUS_V4) for (const u of l.units) {
    u.topics = u.topics.map((t) => {
      const keep = t.requires.filter((r) => seen.has(r.toLowerCase()));
      for (const r of t.requires) if (!keep.includes(r)) DROPPED_REQUIRES.push(`${t.term} no longer requires ${r}`);
      seen.add(t.term.toLowerCase());
      return keep.length === t.requires.length ? t : { ...t, requires: keep };
    });
  }
}

export function findV4(term: string) {
  for (const l of SYLLABUS_V4) for (const u of l.units) for (const t of u.topics) if (t.term === term) return { term, kind: t.kind, level: l.level, levelName: l.name, unitName: u.name, requires: t.requires };
  return null;
}

if (process.argv[1]?.endsWith('syllabus-v4.ts')) {
  const all = SYLLABUS_V4.flatMap((l) => l.units.flatMap((u) => u.topics));
  const seen = new Set<string>(); const errs: string[] = [];
  for (const t of all) {
    if (seen.has(t.term.toLowerCase())) errs.push(`duplicate ${t.term}`);
    for (const a of t.aka ?? []) if (seen.has(a.toLowerCase())) errs.push(`aka clash ${a}`);
    seen.add(t.term.toLowerCase());
    for (const a of t.aka ?? []) seen.add(a.toLowerCase());
  }
  const cs = all.filter((t) => t.kind === 'cs').length;
  console.log(`${all.length} topics; cs ${cs} (${((100 * cs) / all.length).toFixed(1)}%); ${errs.length} errors; dropped requires: ${DROPPED_REQUIRES.join('; ')}`);
  for (const e of errs) console.log(' -', e);
  for (const l of SYLLABUS_V4) console.log(`L${l.level} ${l.name} (${l.units.reduce((s, u) => s + u.topics.length, 0)}): ${l.units.map((u) => `${u.name} ${u.topics.length}`).join(' | ')}`);
}
