/**
 * Field Notes tip lab (Lucas, 2026-11-27: "show me a lab of 20 real outputs from the new system so I can rate them").
 *
 *   npx tsx scripts/field_notes_tip_lab.ts --dry                 # collect only: counts and the scoring queue; no model call
 *   npx tsx scripts/field_notes_tip_lab.ts --live --out <file>   # score with @4, pick 20, write them; capped spend
 *   npx tsx scripts/field_notes_tip_lab.ts --live --rewrite <earlier out> --out <file>
 *       # rewrite an earlier lab's tips with the current Writer: same tips, same posts, re-fetched source text
 *       # (Lucas, 2026-11-28: compare the new copy rules against batch 3 directly)
 *
 * The same code a run uses: the registry collect, scoringOrder, README/page enrichment, the @4 scorer (Jev), selectTips
 * (lab: pure score order, no mix caps), then writePost (Writer, Editor, model fact check, gates) on each post's tips. Nothing is saved: no
 * field_notes or intake row is read or written, so the pool and the nightly run are untouched (CLAUDE.md Rule 2).
 *
 * LIVE (--live) makes real Claude and Jev calls under a hard cap (--cap, default $1.20, the budget meter refuses past
 * it). A person starts it (CLAUDE.md Rule 1); tests never import this file.
 */
import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}
loadEnvFile(path.join(process.cwd(), '.env.local'));

const arg = (name: string, fallback: string): string => {
  const a = process.argv.slice(2);
  const i = a.indexOf(name);
  return i >= 0 && a[i + 1] ? a[i + 1]! : fallback;
};
const LIVE = process.argv.includes('--live');
const SLOTS = Number(arg('--score', '150'));
const TIPS = Number(arg('--tips', '20'));
const POST_SIZE = Number(arg('--post', '5'));
const CAP = Number(arg('--cap', '1.20'));
const OUT = arg('--out', 'tip-lab-live.json');
const EXCLUDE = arg('--exclude', '');
const REWRITE = arg('--rewrite', '');
type EarlierTip = { post: number; sourceUrl: string; sourceLabel: string };
const earlier: EarlierTip[] = REWRITE ? (JSON.parse(fs.readFileSync(REWRITE, 'utf8')) as { tips: EarlierTip[] }).tips : [];
const CONCURRENCY = 6;

async function main(): Promise<void> {
  const { fetchJson, fetchText, fetchPageFollowingRedirects } = await import('@/lib/reels/net/http');
  const { SOURCE_REGISTRY, collectThinCandidates } = await import('@/lib/field-notes/sources/registry');
  const { PAGE_MAX_BYTES } = await import('@/lib/field-notes/sources/enrich');
  const { githubApiHeaders } = await import('@/lib/field-notes/sources/github-search');
  const { dedupeCandidates } = await import('@/lib/field-notes/sources/candidate');
  const { scoringOrder, selectTips, subjectKeys, MAX_CANDIDATES_PER_SOURCE } = await import('@/lib/field-notes/sources/select');
  const { FIELD_NOTES_SCORE } = await import('@/lib/field-notes/sources/questions');
  const { PLACEHOLDER_USE, TIP_SLIDES_MIN } = await import('@/lib/field-notes/types');

  const now = new Date();
  const SOURCE_MAX_BYTES = 16_000_000;
  const deps = {
    fetchText: (url: string) => fetchText(url, { retries: 0, timeoutMs: 15_000, maxBytes: SOURCE_MAX_BYTES }),
    fetchJson: <T>(url: string) => fetchJson<T>(url, { retries: 0, timeoutMs: 15_000, maxBytes: SOURCE_MAX_BYTES, headers: githubApiHeaders(url) }),
    fetchEnrichText: (url: string) => fetchText(url, { retries: 0, timeoutMs: 15_000, maxBytes: PAGE_MAX_BYTES }),
    fetchPage: (url: string) => fetchPageFollowingRedirects(url, { retries: 0, timeoutMs: 15_000, blockPrivate: true, maxBytes: PAGE_MAX_BYTES }),
    now,
    since: new Date(now.getTime() - 45 * 86_400_000),
  };
  const thin = await collectThinCandidates(SOURCE_REGISTRY, deps);
  const excluded = new Set<string>(EXCLUDE ? (JSON.parse(fs.readFileSync(EXCLUDE, 'utf8')) as string[]) : []);
  const found = dedupeCandidates(thin.candidates);
  const fresh = found.filter((c) => !excluded.has(c.sourceUrl));
  const wanted = new Set(earlier.map((t) => t.sourceUrl));
  let queue0 = REWRITE ? fresh.filter((c) => wanted.has(c.sourceUrl)) : scoringOrder(fresh, { slots: SLOTS, perSource: MAX_CANDIDATES_PER_SOURCE });
  let enrichMore: ((cs: typeof queue0) => Promise<typeof queue0>) | null = null;
  if (REWRITE) {
    // A GitHub search moves day to day. A repo the earlier lab drew that today's search no longer returns is fetched by
    // name through its own source entry (a `repo:owner/name` search), so it gets the same candidate and README text.
    const missing = earlier.filter((t) => !queue0.some((c) => c.sourceUrl === t.sourceUrl));
    const byName = missing.flatMap((t) => {
      const entry = SOURCE_REGISTRY.find((e) => e.label === t.sourceLabel);
      const m = t.sourceUrl.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/);
      return entry && entry.type === 'github-search' && m ? [{ ...entry, query: `repo:${m[1]}`, perPage: 1 }] : [];
    });
    if (byName.length) {
      const more = await collectThinCandidates(byName as typeof SOURCE_REGISTRY, { ...deps, since: new Date(0) });
      const extra = dedupeCandidates(more.candidates).filter((c) => wanted.has(c.sourceUrl) && !queue0.some((q) => q.sourceUrl === c.sourceUrl));
      queue0 = [...queue0, ...extra];
      enrichMore = (cs) => more.enrich(cs);
      if (more.failures.length) console.log(`by-name failures ${JSON.stringify(more.failures)}`);
    }
  }
  if (REWRITE) console.log(`rewrite: found ${queue0.length} of ${wanted.size}; missing ${JSON.stringify([...wanted].filter((u) => !queue0.some((c) => c.sourceUrl === u)))}`);
  const bySource = new Map<string, number>();
  for (const c of queue0) bySource.set(c.sourceLabel, (bySource.get(c.sourceLabel) ?? 0) + 1);
  console.log(JSON.stringify({ collected: found.length, excluded: found.length - fresh.length, queued: queue0.length, failures: thin.failures, bySource: Object.fromEntries(bySource) }, null, 1));
  if (!LIVE) {
    console.log(`dry: no model call. --live would score ${queue0.length} (about $${(queue0.length * 0.0003).toFixed(2)}) and write ${TIPS} tips in ${Math.ceil(TIPS / POST_SIZE)} posts (about $${(Math.ceil(TIPS / POST_SIZE) * 0.2).toFixed(2)}), capped at $${CAP.toFixed(2)}.`);
    return;
  }

  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const { createFieldNotesBudget } = await import('@/lib/field-notes/budget');
  const { scoreCandidate } = await import('@/lib/field-notes/sources/score');
  const { writePost } = await import('@/lib/field-notes/write');
  const budget = createFieldNotesBudget({ capUsd: CAP });
  const anthropic = newAnthropic();
  const claude = budget.guardClaude({ messages: { create: (params) => anthropic.messages.create(params) } });
  const jev = budget.guardJev(liveJevTransport);

  // Each collect enriches its own candidates: today's search results here, the by-name ones through their own collect.
  const inSearch = (c: (typeof queue0)[number]) => thin.candidates.some((t) => t.sourceUrl === c.sourceUrl);
  const fromSearch = queue0.filter(inSearch);
  const byNameOnly = queue0.filter((c) => !inSearch(c));
  const queue = [
    ...(await thin.enrich(fromSearch).catch(() => fromSearch)),
    ...(enrichMore ? await enrichMore(byNameOnly).catch(() => byNameOnly) : byNameOnly),
  ];
  const today = now.toISOString().slice(0, 10);
  type Scored = Awaited<ReturnType<typeof scoreCandidate>>;
  const scored: Scored[] = [];
  let next = 0;
  // Scoring keeps a reserve for the writing: it stops at 30 percent of the cap.
  const scoreCap = CAP * 0.3;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < queue.length && budget.jevUsd() < scoreCap) {
      const c = queue[next++]!;
      try {
        scored.push(await scoreCandidate(c, { transport: jev, today }));
      } catch (e) {
        console.error(`score failed ${c.sourceUrl}: ${String(e).slice(0, 160)}`);
      }
    }
  }));
  scored.sort((a, b) => b.score - a.score);
  const rank = new Map(scored.map((s, i) => [s.candidate.sourceUrl, i + 1]));
  console.log(`scored ${scored.length}, jev $${budget.jevUsd().toFixed(3)}; top score ${scored[0]?.score.toFixed(3)}`);

  // Lucas, 2026-11-27: "Don't enforce the repo cap right now. I want to see competition results without the cap."
  // The lab picks purely by @4 score, one per subject or repo (subjectKeys), with no mix rule (repo cap, feature slot,
  // want or technique caps), in chunks of POST_SIZE. What the capped post rules would pick is recorded for comparison.
  const positive = scored.filter((s) => s.score > 0);
  const seen = new Set<string>();
  const picked: Scored[] = [];
  for (const s of REWRITE ? [] : positive) {
    if (picked.length >= TIPS) break;
    const keys = subjectKeys(s);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    picked.push(s);
  }
  const posts: Scored[][] = [];
  if (REWRITE) {
    // Same posts, same order within each post, as the earlier lab.
    const byUrl = new Map(scored.map((s) => [s.candidate.sourceUrl, s]));
    for (const t of earlier) {
      const s = byUrl.get(t.sourceUrl);
      if (!s) continue;
      (posts[t.post - 1] ??= []).push(s);
      picked.push(s);
    }
    for (let i = 0; i < posts.length; i++) posts[i] ??= [];
  } else {
    for (let i = 0; i < picked.length; i += POST_SIZE) posts.push(picked.slice(i, i + POST_SIZE));
  }
  const takenUrls = picked.map((p) => p.candidate.sourceUrl);
  const cappedPicks: string[] = [];
  {
    let left = positive;
    while (cappedPicks.length < TIPS && left.length >= TIP_SLIDES_MIN) {
      const size = Math.min(POST_SIZE, TIPS - cappedPicks.length);
      const pick = selectTips({ now, tipExpiryDays: 3650, scored: left, minTotal: Math.min(TIP_SLIDES_MIN, size), postedUrls: cappedPicks }, Math.max(size, TIP_SLIDES_MIN));
      if (!pick.length) break;
      const used = new Set(pick.map((p) => p.candidate.sourceUrl));
      cappedPicks.push(...used);
      left = left.filter((x) => !used.has(x.candidate.sourceUrl));
    }
  }

  const out: Record<string, unknown>[] = [];
  for (const [pi, post] of posts.entries()) {
    if (!post.length) continue;
    const tips = post.map((s, i) => ({
      id: `p${pi + 1}-t${i + 1}`, createdAt: now.toISOString(), sourceKind: s.candidate.sourceKind, sourceUrl: s.candidate.sourceUrl,
      sourceLabel: s.candidate.sourceLabel, subject: s.candidate.sourceLabel.slice(0, 200), leaf: s.leaf, want: s.want, tier: s.tier,
      purposes: s.purposes, fresh: s.fresh, useWithResult: PLACEHOLDER_USE, untrustedContent: s.candidate.untrustedContent, score: s.score,
      status: 'candidate' as const, seededBy: null,
    }));
    let written: Awaited<ReturnType<typeof writePost>> | null = null;
    let error: string | null = null;
    try {
      written = await writePost(claude, tips, { factCheck: 'model' });
    } catch (e) {
      error = String(e).slice(0, 300);
    }
    console.log(`post ${pi + 1}: ${written?.ok ? 'ok' : `not ok (${error ?? (written as { reason?: string } | null)?.reason})`}; claude $${budget.claudeUsd().toFixed(3)}`);
    for (const [i, t] of tips.entries()) {
      const s = post[i]!;
      const slide = written?.draft?.slides.find((x) => x.tipId === t.id);
      const skip = written?.skipped?.find((x) => x.tipId === t.id);
      const drop = written?.dropped?.find((x) => x.tipId === t.id);
      out.push({
        id: t.id, post: pi + 1, scoreRank: rank.get(t.sourceUrl), score: s.score, answers: s.answers, leaf: s.leaf, want: s.want, tier: s.tier,
        sourceLabel: t.sourceLabel, sourceUrl: t.sourceUrl, sourceTitle: s.candidate.untrustedContent.split('\n')[0]!.slice(0, 160),
        headline: slide?.headline ?? null, body: slide?.body ?? null, name: slide?.name ?? null, tryIt: slide?.tryIt ?? null,
        outcome: slide ? (drop ? 'dropped' : 'slide') : skip ? 'skipped' : drop ? 'dropped' : written?.ok === false ? 'post-failed' : 'missing',
        missing: skip?.missing ?? null, dropped: drop ?? null, postNotes: written?.notes ?? [], postError: error ?? (written?.ok === false ? written.reason : null),
      });
    }
  }
  const topUnpicked = scored.slice(0, 40).filter((s) => !takenUrls.includes(s.candidate.sourceUrl))
    .map((s) => ({ scoreRank: rank.get(s.candidate.sourceUrl), score: s.score, leaf: s.leaf, sourceLabel: s.candidate.sourceLabel, sourceUrl: s.candidate.sourceUrl, title: s.candidate.untrustedContent.split('\n')[0]!.slice(0, 120) }));
  fs.writeFileSync(OUT, JSON.stringify({
    version: FIELD_NOTES_SCORE.version, ranAt: now.toISOString(), scored: scored.length,
    usd: { jev: budget.jevUsd(), claude: budget.claudeUsd() }, tips: out, topUnpicked,
    cappedRulesWouldPick: cappedPicks, cappedOverlap: cappedPicks.filter((u) => takenUrls.includes(u)).length,
    allScored: scored.map((s) => ({ score: s.score, leaf: s.leaf, sourceLabel: s.candidate.sourceLabel, sourceUrl: s.candidate.sourceUrl, title: s.candidate.untrustedContent.split('\n')[0]!.slice(0, 120) })),
  }, null, 1));
  console.log(`wrote ${OUT}: ${out.length} tips; total $${(budget.jevUsd() + budget.claudeUsd()).toFixed(3)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
