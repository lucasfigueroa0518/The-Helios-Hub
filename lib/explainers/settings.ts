import type { ExplainersDb, Queryable } from '@/lib/explainers/db';
import { REFILL_CAP_DEFAULT_USD } from '@/lib/content-type/state';
import { MODES, type Mode } from '@/lib/explainers/types';

/**
 * Settings shared by the page and the worker. Defaults are the kickoff
 * decisions (E-16 to E-20, amendments A-4, A-5, A-7) and match the seed rows
 * in db/explainers_schema.sql.
 */
export type ExplainersSettings = {
  mode: Mode;
  /** A-5, A-7: off means no daily idea cycle and no promotion. */
  auto_render: boolean;
  per_reel_cap_usd: number;
  /** Production only (E-17). */
  daily_render_cap: number;
  /** Production only, renders plus the idea pipeline (A-4). */
  daily_spend_cap_usd: number;
  pool_size: number;
  /**
   * The spend cap of one idea refill (generation, scoring, dedupe into explainers.topics; settings standard D14).
   * The refill runs in every state, so this, not auto_render, bounds its spend.
   */
  pool_refill_cap_usd: number;
  ideas_per_day: number;
  /** Duplicate history for the dedupe (ideas coverage, 2026-11-03: 120 days). */
  dedupe_lookback_days: number;
  /** How far back the generator's prompt lists the picked buckets' renders (ideas coverage: 90 days, for token cost). */
  prompt_history_days: number;
  voice_name: string;
  voice_id: string | null;
  /** Session B's orchestrator: dispatch, assembly, picture-check fixes (Explainers 4.2). */
  orchestrator_model: string;
  /**
   * Who runs the build (Steps 3.1–6): 'code' (cost fix 1, 2026-10-28: lib/explainers/render/build.ts runs
   * the same commands, dispatches and checks with no orchestrator model) or 'agent' (the Sonnet
   * orchestrator session on orchestrator_model, as before).
   */
  build_runner: 'code' | 'agent';
  /** Explainers 4.2: the director, Session A (both passes) and its one fix session. */
  director_model: string;
  /**
   * The `look: world` and `look: blend` frame builders (`frame-worker-scene`), the mechanism builders'
   * fallback when tech_frame_worker_model is unset, and the legacy `frame-worker` Real Case uses.
   */
  frame_worker_model: string;
  /** Explainers 4.1: the scene builder (world.js, identity.js, the set). */
  scene_builder_model: string;
  /** Explainers 4.3: the `look: mechanism` frame builders (frame-worker-tech); world and blend stay on frame_worker_model. */
  tech_frame_worker_model: string;
  /** Explainers 4.1: the required picture check, with vision over the shot sequences. */
  picture_check_model: string;
  /** Explainers 4.2: the understanding test's two readers and its diagnosis call. */
  reader_model: string;
  idea_model: string;
  /** The analogy writer's model (EX3-123): Opus, separate from the idea model. */
  analogy_model: string;
  music_enabled: boolean;
  sfx_enabled: boolean;
  theme_brief_version: string;
  /**
   * Frame 1's voice (EX6-14, D124): 'silent' (the default) opens on the silent visual hook, with music,
   * the opener's sounds and the AI 101 wordmark held readable before the cut (D125), straight
   * into the quick definition; 'spoken' restores the opener line ("In the next minute, this ___ will
   * teach you an AI concept.") exactly as before.
   */
  opener_voice: OpenerVoice;
  /**
   * The opener frame (2026-11-28, Lucas: "Lets get rid of the opening beat … I just want to go straight to the
   * definition"; inactive, never deleted). false (the default): no frame 1; the reel opens on the quick definition,
   * whose picture carries the hook. true restores the opener bank exactly as before, with opener_voice.
   */
  opener_on: boolean;
};

export type OpenerVoice = 'silent' | 'spoken';
export const OPENER_VOICES: readonly OpenerVoice[] = ['silent', 'spoken'];

export type SettingKey = keyof ExplainersSettings;

export const DEFAULT_SETTINGS: ExplainersSettings = {
  mode: 'development',
  auto_render: false,
  // Explainers 3.1 (EX3-72): $8 per reel (Lucas, 2026-10-13).
  per_reel_cap_usd: 8,
  // SH-49: two renders a day.
  daily_render_cap: 2,
  daily_spend_cap_usd: 10,
  pool_size: 25,
  // D14: refills that call Claude are capped at $0.50 by default.
  pool_refill_cap_usd: REFILL_CAP_DEFAULT_USD.explainers,
  ideas_per_day: 3,
  // Ideas coverage (Lucas, 2026-11-03): dedupe against 120 days; the prompt carries 90.
  dedupe_lookback_days: 120,
  prompt_history_days: 90,
  voice_name: 'Lucas Figueroa',
  voice_id: null,
  orchestrator_model: 'claude-sonnet-5-5',
  build_runner: 'code',
  // Explainers 4.2 (Lucas, turn 16, option 2): Opus for the director (both passes and the fix) and the
  // scene builder; Sonnet for every frame builder, the picture check and the readers.
  director_model: 'claude-opus-5-5',
  frame_worker_model: 'claude-sonnet-5-5',
  scene_builder_model: 'claude-opus-5-5',
  tech_frame_worker_model: 'claude-opus-5-5', // mechanism frames on Opus (2026-10-28)
  picture_check_model: 'claude-haiku-5-5', // one vision call over contact grids (cost fix 2026-10-28)
  reader_model: 'claude-sonnet-5-5',
  idea_model: 'claude-sonnet-5-5',
  // Explainers 3.9 (EX3-123; Lucas, 2026-10-25: "Opus").
  analogy_model: 'claude-opus-5-5',
  music_enabled: true,
  sfx_enabled: true,
  // Teaching 2.0 (2026-11-28; v4 since EX3-123). An existing database keeps its stored version until Lucas flips it.
  theme_brief_version: 'v6',
  // EX6-14 (D124; Lucas, round 30): no spoken opener line. 'spoken' brings it back.
  opener_voice: 'silent',
  opener_on: false,
};

type Parser<K extends SettingKey> = (value: unknown) => ExplainersSettings[K];

function fail(key: string, expected: string, value: unknown): never {
  throw new Error(`explainers setting ${key} must be ${expected}, got ${JSON.stringify(value)}`);
}

function bool<K extends SettingKey>(key: K): Parser<K> {
  return (value) =>
    (typeof value === 'boolean' ? value : fail(key, 'a boolean', value)) as ExplainersSettings[K];
}

function positiveNumber<K extends SettingKey>(key: K): Parser<K> {
  return (value) =>
    (typeof value === 'number' && Number.isFinite(value) && value > 0
      ? value
      : fail(key, 'a positive number', value)) as ExplainersSettings[K];
}

function integer<K extends SettingKey>(key: K, min: number): Parser<K> {
  return (value) =>
    (typeof value === 'number' && Number.isInteger(value) && value >= min
      ? value
      : fail(key, `an integer >= ${min}`, value)) as ExplainersSettings[K];
}

function text<K extends SettingKey>(key: K): Parser<K> {
  return (value) =>
    (typeof value === 'string' && value.trim().length > 0
      ? value
      : fail(key, 'a non-empty string', value)) as ExplainersSettings[K];
}

const PARSERS: { [K in SettingKey]: Parser<K> } = {
  mode: (value) =>
    MODES.includes(value as Mode) ? (value as Mode) : fail('mode', MODES.join(' or '), value),
  auto_render: bool('auto_render'),
  per_reel_cap_usd: positiveNumber('per_reel_cap_usd'),
  daily_render_cap: integer('daily_render_cap', 0),
  daily_spend_cap_usd: positiveNumber('daily_spend_cap_usd'),
  pool_size: integer('pool_size', 1),
  pool_refill_cap_usd: positiveNumber('pool_refill_cap_usd'),
  ideas_per_day: integer('ideas_per_day', 1),
  dedupe_lookback_days: integer('dedupe_lookback_days', 0),
  prompt_history_days: integer('prompt_history_days', 0),
  voice_name: text('voice_name'),
  voice_id: (value) => (value === null ? null : text('voice_id')(value)),
  orchestrator_model: text('orchestrator_model'),
  director_model: text('director_model'),
  frame_worker_model: text('frame_worker_model'),
  scene_builder_model: text('scene_builder_model'),
  tech_frame_worker_model: text('tech_frame_worker_model'),
  build_runner: (value) => (value === 'code' || value === 'agent' ? value : fail('build_runner', 'code or agent', value)),
  picture_check_model: text('picture_check_model'),
  reader_model: text('reader_model'),
  idea_model: text('idea_model'),
  analogy_model: text('analogy_model'),
  music_enabled: bool('music_enabled'),
  sfx_enabled: bool('sfx_enabled'),
  theme_brief_version: text('theme_brief_version'),
  opener_on: bool('opener_on'),
  opener_voice: (value) =>
    OPENER_VOICES.includes(value as OpenerVoice) ? (value as OpenerVoice) : fail('opener_voice', OPENER_VOICES.join(' or '), value),
};

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(PARSERS, key);
}

export function parseSetting<K extends SettingKey>(key: K, value: unknown): ExplainersSettings[K] {
  return PARSERS[key](value);
}

/**
 * Stored rows over defaults. Unknown keys are ignored (Explainers 4.2 removed `scene_frame_model` and
 * `tech_frame_model`: a database that still has them keeps the rows, and nothing reads them); a
 * stored value that fails validation throws, because these values gate spend.
 */
export async function loadSettings(db: Queryable): Promise<ExplainersSettings> {
  const { rows } = await db.query<{ key: string; value: unknown }>(
    'SELECT key, value FROM explainers.settings',
  );
  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (!isSettingKey(row.key)) continue;
    (settings as Record<SettingKey, unknown>)[row.key] = parseSetting(row.key, row.value);
  }
  return settings;
}

export async function saveSetting<K extends SettingKey>(
  db: ExplainersDb | Queryable,
  key: K,
  value: unknown,
): Promise<ExplainersSettings[K]> {
  const parsed = parseSetting(key, value);
  await db.query(
    `INSERT INTO explainers.settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(parsed)],
  );
  return parsed;
}

export async function loadThemeBrief(db: Queryable, version: string): Promise<string> {
  const { rows } = await db.query<{ body: string }>(
    'SELECT body FROM explainers.theme_briefs WHERE version = $1',
    [version],
  );
  if (!rows[0]) throw new Error(`explainers theme brief ${version} not found`);
  return rows[0].body;
}
