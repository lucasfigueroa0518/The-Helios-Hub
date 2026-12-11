/**
 * wild_card.settings (hub-contract.md §Settings): one row per key, value jsonb. A missing or
 * malformed row reads as its default (SETTING_DEFAULTS), so a fresh database is fully off.
 */
import { SETTING_DEFAULTS, type Q, type WildCardSettings } from './types';

export type { WildCardSettings } from './types';

/** Table key for each field. */
export const SETTING_KEYS: { readonly [K in keyof WildCardSettings]: string } = {
  autoRun: 'auto_run',
  requireApproval: 'require_approval',
  publishingLive: 'publishing_live',
  nightHourNy: 'night_hour_ny',
  stockTarget: 'stock_target',
  maxPerNight: 'max_per_night',
  nightCapUsd: 'night_cap_usd',
  seedCapUsd: 'seed_cap_usd',
  ideaPoolSize: 'idea_pool_size',
  coverDays: 'cover_days',
};

const FIELD_BY_KEY = new Map<string, keyof WildCardSettings>(
  (Object.entries(SETTING_KEYS) as [keyof WildCardSettings, string][]).map(([f, k]) => [k, f]),
);

const INTEGER_FIELDS = new Set<keyof WildCardSettings>(['nightHourNy', 'stockTarget', 'maxPerNight', 'ideaPoolSize', 'coverDays']);

/** The value if it fits the field, else null. */
function valid(field: keyof WildCardSettings, v: unknown): WildCardSettings[keyof WildCardSettings] | null {
  const def = SETTING_DEFAULTS[field];
  if (typeof def === 'boolean') return typeof v === 'boolean' ? v : null;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  if (INTEGER_FIELDS.has(field) && !Number.isInteger(n)) return null;
  if (field === 'nightHourNy' && n > 23) return null;
  return n;
}

export const READ_SETTINGS_SQL = `SELECT key, value FROM wild_card.settings`;

export async function readSettings(q: Q): Promise<WildCardSettings> {
  const { rows } = await q(READ_SETTINGS_SQL);
  const out: WildCardSettings = { ...SETTING_DEFAULTS };
  for (const r of rows) {
    const field = FIELD_BY_KEY.get(String(r.key));
    if (!field) continue;
    const v = valid(field, r.value);
    if (v !== null) (out as unknown as Record<string, unknown>)[field] = v;
  }
  // Decision 5: Wild Card always needs a person's approval, whatever a row says.
  out.requireApproval = true;
  return out;
}

export const WRITE_SETTING_SQL = `INSERT INTO wild_card.settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`;

/**
 * Writes one setting. `key` is the table key (`auto_run`) or the field name (`autoRun`). An unknown
 * key, a value of the wrong type, or require_approval = false throws.
 */
export async function writeSetting(q: Q, key: string, value: unknown): Promise<void> {
  const field = FIELD_BY_KEY.get(key) ?? (key in SETTING_KEYS ? (key as keyof WildCardSettings) : undefined);
  if (!field) throw new Error(`wild_card.settings: unknown key "${key}"`);
  const v = valid(field, value);
  if (v === null) throw new Error(`wild_card.settings: ${SETTING_KEYS[field]} cannot be ${JSON.stringify(value)}`);
  if (field === 'requireApproval' && v !== true) throw new Error('wild_card.settings: Wild Card always requires approval (decision 5)');
  await q(WRITE_SETTING_SQL, [SETTING_KEYS[field], JSON.stringify(v)]);
}
