/**
 * The architect's client tools (generator-contract.md §3):
 *
 * - open_look: one house look's note in full, as plain text (what it fits, what marks it, its durable
 *   assets and where they live, what makes it, its source of truth, what breaks it).
 * - bank_lookup: short rows from one of our asset banks, through the injected ArchitectSources.
 *
 * Both are read-only and free. Live bank sources (liveArchitectSources) read local manifests and, for
 * photos, run SELECTs through the photo bank's own reader; nothing writes, nothing fetches the web,
 * nothing pays. Tests and stub runs pass stand-in banks (stub.ts).
 */
import { CAPABILITIES, LOOKS, type LookNote } from '@/lib/capabilities';
import { createBankReader } from '@/lib/media-library/reader';
import type { Query } from '@/lib/media-library/types';
import { loadObjects } from '@/lib/real-case/objects/bank';
import { loadCutouts } from '@/lib/real-case/bank';
import { LOGO_COMPANIES } from '@/lib/social-hub/blue-chip-players';
import { logoFor, missingLogos } from '@/lib/social-hub/logo-bank';
import { clampLimit } from '@/lib/wild-card/ideator/lookups';
import { errorText, type ClientToolResult } from '@/lib/wild-card/ideator/loop';

import { bannedRecognized, readRecognizedBank } from './recognized';
import type { ArchitectSources } from './types';

export { clampLimit };
export const BANK_LOOKUP_MAX_ROWS = 15;

export type BankRow = Awaited<ReturnType<ArchitectSources['bankLookup']>>[number];

const field = (input: unknown, key: string): unknown => (input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined);
const fail = (text: string): ClientToolResult => ({ content: text, isError: true, note: text });

// ---------- open_look ----------

/** One look note in full, as plain text. */
export function lookNoteText(look: LookNote): string {
  const toolName = (id: string) => CAPABILITIES.find((c) => c.id === id)?.name ?? id;
  return [
    `Look: ${look.name} (${look.id})`,
    '',
    `Fits: ${look.fits}`,
    '',
    `What marks it: ${look.signature}`,
    '',
    'Durable assets:',
    ...(look.durableAssets.length ? look.durableAssets.map((a) => `- ${a.path}: ${a.what}`) : ['- none']),
    '',
    `Made with: ${look.madeWith.length ? look.madeWith.map(toolName).join('; ') : 'no tool named'}`,
    `Source of truth: ${look.sourceOfTruth ?? "this repo's code"}`,
    `Defined in: ${look.paths.join(', ') || 'no files named'}`,
    '',
    `What breaks it: ${look.never}`,
    '',
    `Note last checked: ${look.updated}`,
  ].join('\n');
}

/** `- title — detail · ref`, leaving out the parts a row doesn't have. */
export function bankRowLine(r: BankRow): string {
  return ['-', r.title.trim() || '(untitled)', r.detail.trim() ? `— ${r.detail.trim()}` : null, r.ref.trim() ? `· ${r.ref.trim()}` : null].filter(Boolean).join(' ');
}

export function makeArchitectTools(a: { sources: ArchitectSources; looks?: readonly LookNote[] }): { run(name: string, input: unknown): Promise<ClientToolResult> } {
  const looks = a.looks ?? LOOKS;

  function openLook(input: unknown): ClientToolResult {
    const id = String(field(input, 'look') ?? '').trim();
    const look = looks.find((l) => l.id === id);
    if (!look) return fail(`No look "${id}"; use one of: ${looks.map((l) => l.id).join(', ')}.`);
    return { content: lookNoteText(look), isError: false, note: `${look.id}, ${look.durableAssets.length} durable assets` };
  }

  async function bankLookup(input: unknown): Promise<ClientToolResult> {
    const bank = String(field(input, 'bank') ?? '').trim();
    if (!a.sources.banks.includes(bank)) return fail(`No bank "${bank}"; use one of: ${a.sources.banks.join(', ')}.`);
    const query = String(field(input, 'query') ?? '').trim();
    const limit = clampLimit(field(input, 'limit'));
    let rows: BankRow[];
    try {
      rows = await a.sources.bankLookup(bank, query, limit);
    } catch (err) {
      return fail(`Lookup failed: ${errorText(err)}`);
    }
    rows = rows.slice(0, limit);
    return { content: rows.length ? rows.map(bankRowLine).join('\n') : 'No rows.', isError: false, note: `${rows.length} rows` };
  }

  return {
    async run(name, input) {
      if (name === 'open_look') return openLook(input);
      if (name === 'bank_lookup') return bankLookup(input);
      return fail(`No tool named ${name}.`);
    },
  };
}

// ---------- live bank sources (free and read-only) ----------

/** Words of two letters or more, lower-cased. */
export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
}

/** Rows ranked by how many query words their text holds; an empty query keeps them all, in order. */
export function rankByQuery<T>(items: readonly T[], text: (t: T) => string, query: string, limit: number): T[] {
  const words = queryWords(query);
  if (!words.length) return items.slice(0, limit);
  return items
    .map((item, i) => {
      const hay = text(item).toLowerCase();
      return { item, i, hits: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.hits > 0)
    .sort((x, y) => y.hits - x.hits || x.i - y.i)
    .slice(0, limit)
    .map((x) => x.item);
}

/** Refuses any statement that is not a plain read, so a wrapped query can never write. */
export function selectOnly(query: Query): Query {
  return async (text, params) => {
    if (!/^\s*(SELECT|WITH)\b/i.test(text) || /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|COPY|SET)\b/i.test(text)) {
      throw new Error('bank lookups run read-only statements only');
    }
    return query(text, params);
  };
}

/** The logo bank: every company we can badge, and the ones we can't (with why). Local manifest only. */
export function logoRows(query: string, limit: number): BankRow[] {
  const missing = new Map(missingLogos().map((m) => [m.id, m.reason]));
  const rows = LOGO_COMPANIES.map((c): BankRow & { hay: string } => {
    const logo = logoFor(c.id);
    if (!logo) return { title: c.name, detail: `not in the bank: ${missing.get(c.id) ?? 'no logo yet'}`, ref: '', hay: `${c.name} ${c.id}` };
    return {
      title: c.name,
      detail: `${logo.mark ?? 'wordmark'} on a ${logo.plate} plate, ${logo.width}×${logo.height}; credit "${logo.credit}"`,
      ref: logo.file,
      hay: `${c.name} ${c.id}`,
    };
  });
  return rankByQuery(rows, (r) => r.hay, query, limit).map(({ hay: _hay, ...r }) => r);
}

/** Cut-out people (approved Commons portraits) and banked objects and drawings. Local manifests only. */
export function cutoutRows(query: string, limit: number, root: string = process.cwd()): BankRow[] {
  const people = loadCutouts(root)
    .filter((c) => c.approved)
    .map((c) => ({ title: c.name, detail: `person cutout, transparent PNG ${c.width}×${c.height}; credit "${c.credit}"`, ref: c.file }));
  const objects = loadObjects(root)
    .filter((o) => o.approved)
    .map((o) => ({ title: o.name, detail: `${o.kind.replace('-', ' ')}, transparent PNG ${o.width}×${o.height}; ${o.license}, credit "${o.credit}"`, ref: o.file }));
  return rankByQuery([...people, ...objects], (r) => `${r.title} ${r.detail}`, query, limit);
}

/** Recognized images we already hold (G32): a fallback names one we have before one we'd have to find. Banned templates never show. */
export async function recognizedRows(query: string, limit: number, root: string = process.cwd()): Promise<BankRow[]> {
  const held = (await readRecognizedBank(root)).filter((r) => !bannedRecognized(r.name));
  const rows = held.map((r) => ({ title: r.name, detail: `recognized image we hold${r.fromPost ? `, first found for ${r.fromPost}` : ''}`, ref: r.slug }));
  return rankByQuery(rows, (r) => `${r.title} ${r.detail}`, query, limit);
}

export const LIVE_BANKS = ['logos', 'cutouts', 'photos', 'recognized'] as const;

/**
 * The live banks. logos and cutouts read local manifests, recognized the recognized images we hold. photos asks the photo bank's reader for
 * cleared scene photos by tag (SELECT only, wrapped in selectOnly); it answers only while the bank is
 * switched on as a finder source, and says so when it isn't. `query` defaults to the hub's read helper.
 */
export function liveArchitectSources(o: { query?: Query; root?: string } = {}): ArchitectSources {
  const root = o.root ?? process.cwd();
  let reader: ReturnType<typeof createBankReader> | null = null;
  const photoReader = async () => {
    if (reader) return reader;
    const q: Query = o.query ?? (await import('@/lib/social-hub/db')).liveHubQuery;
    reader = createBankReader({ query: selectOnly(q) });
    return reader;
  };
  return {
    banks: LIVE_BANKS,
    async bankLookup(bank, query, limit) {
      if (bank === 'logos') return logoRows(query, limit);
      if (bank === 'cutouts') return cutoutRows(query, limit, root);
      if (bank === 'recognized') return recognizedRows(query, limit, root);
      if (bank === 'photos') {
        const r = await photoReader();
        if ((await r.mode()) === 'off') throw new Error('the photo bank is switched off as a finder source, so it serves no photos today');
        if (!queryWords(query).length) return [];
        const hits = await r.find({ kind: 'thematic', query, qid: null, recent: new Set(), cover: false, limit });
        return hits.map((h) => ({
          title: h.title || h.tags.slice(0, 4).join(', ') || 'untitled photo',
          detail: `${h.width}×${h.height}, ${h.licence || 'open'} licence, credit "${h.credit}"${h.tags.length ? `; tags: ${h.tags.slice(0, 8).join(', ')}` : ''}`,
          ref: h.url,
        }));
      }
      throw new Error(`unknown bank ${bank}`);
    },
  };
}
