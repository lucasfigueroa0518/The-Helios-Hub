# Prompt caching audit (2026-11-29)

Read-only. No code touched, no live model calls. Tommy asked: "are we not actively doing that?"

## Answer

Yes, caching is active and it hits. Anthropic's own Cost API report (`outreach.anthropic_cost_report_days`, 2026-11-17 to 11-29, 13 days, whole org) shows:

| Bucket | USD | Share of $588 |
|---|---|---|
| Output tokens | ~$239 | 41% |
| Cache writes (5m $180, 1h $26) | ~$207 | 35% |
| Cache reads | ~$127 | 21% |
| Uncached input | ~$20 | 3% |
| Web search | ~$14 | 2% |

Almost no input goes uncached. The worry should not be "no caching" but three smaller things:

1. Cache writes cost more than reads in dollars. Token read:write ratio is about 19:1 on Opus and 8:1 on Sonnet, so reads are healthy. The write bill is large because the prefixes are huge (Explainers sessions, AI Drama producer). It is the price of caching, not a defect.
2. A handful of stages are mis-cached (below).
3. Several spend areas record no cache tokens, so we cannot see them.

Total remaining recoverable from the defects I can quantify: roughly **$15 to $30 a month** against a run rate near $1,350 a month. Nothing here is a big leak.

Caveat: the Cost API figure is org-wide and `workspace_id` is null in every row. The per-type ledgers sum to only about $190 of the $588. The remainder includes one $94 outreach row (`outreach.lead_cost_events`) and probably dev or Claude Code usage on the same org. I cannot attribute it.

## Measured cache-read share, last 14 days

Read share = cache_read / (input + cache_read + cache_write). Sources: `explainers.cost_events`, `reel_ai_drama.cost_events`, `stories.cost_events` (all have `cache_read_tokens` and `cache_write_tokens`).

**Explainers** ($100 total)

| Stage | Read share | USD |
|---|---|---|
| session_b opus | 96% | 54.46 |
| session_b sonnet | 94% | 24.52 |
| session_a opus | 91% | 7.46 |
| analogy_writer | 70% | 2.80 |
| session_fix opus | 92% | 2.74 |
| picture_fix sonnet | 92% | 2.36 |
| idea_generator | 36% | 0.30 |
| post_caption | 15% | 0.12 |
| payload_rewriter | 30% | 0.05 |
| picture_check, wear_check (Haiku) | 0 to 6% | 0.45 |
| session_b Haiku | 0%, 2.7M uncached input | 0.27 |
| understanding_* | no tokens recorded | 1.26 |

**AI Drama** ($67 total)

| Stage | Read share | USD |
|---|---|---|
| producer | 93% | 20.78 |
| director | 44% | 18.00 |
| director_fix | 45% | 6.53 |
| reporting | 95% | 5.72 |
| writer_revise | 10% | 3.51 |
| writer | 8% | 2.77 |
| harvest_look | 44% | 2.53 |
| design_review_fast | 3% | 1.68 |
| design_review_judge | 1% | 1.26 |
| first_viewer | 1% | 1.15 |
| integrity_check | 21% | 1.08 |
| sound_design, creative_pass, story_notes, post_text | 0%, writes only | 1.87 |
| visuals_check | 15% | 0.25 |

**Stories** ($10 total)

| Stage | Read share | USD |
|---|---|---|
| trivia-write | 86% | 4.52 |
| trivia-game-check | 86% | 2.53 |
| md-headlines | 21% | 0.95 |
| gtn-pick | 85% | 0.47 |
| trivia-shorten | 44% | 0.41 |
| roa-write, roa-reveal | 0%, writes only | 0.38 |
| md-final-rank | 2% | 0.12 |
| news-writer, news-rerank (Opus) | no tokens recorded | 0.74 |

**Text on Screen reels** (`reels.cost_events`, $9.2): the table has no cache columns, so reads cannot be seen. `b6-web-search` is $8.37 on 4.5M recorded input tokens across 14 calls (about 320k per call, which is accumulating search results).

**Field Notes and Carousels**: no per-call cost table in the database. Field Notes meters in memory only (`lib/field-notes/budget.ts`). Blind.

## Static audit (every call site, builder followed)

The call-site table with file:line, model, prefix size and status for all about 50 sites is in the session scratch file; the findings that matter:

- **CACHED-OK**: Field Notes (`lib/field-notes/write/prompts.ts:297`), `lib/reels/copy/assemble.ts` (breakpoints at :321, :322, :330, so the earlier grep flag on `writer.ts` was wrong), Reels scene and motion, Explainers caption and idea cycle, AI Drama reporting, producer, writer, story editor and first viewer, Social writer, editor, captioner and reporter, Stories `writeStructured` for the large prompts, Outreach writer, reply and research, Real Case scout and fact check, Memes writer, news writer and ranker.
- No request exceeds 4 breakpoints and 1h always precedes 5m.
- `scripts/stories_worker.ts` and `scripts/explainers_worker.ts` are thin pass-throughs. Caching lives in the builders they call.

## Ranked findings

Savings are per month, scaled from 14-day figures. Prices from `lib/anthropic-pricing.ts` (Opus 5.5 input $4/M, read 0.05x; Sonnet 5.5 input $3/M, read 0.1x; write 1.25x for 5m, 2x for 1h).

| # | Site | Problem | Est. saved / mo | Minimal fix |
|---|---|---|---|---|
| 1 | AI Drama **director fix round** (`lib/reel-ai-drama/writing/director.ts:199`) | The comment says the fix reuses the first plan's cache, but cache is per model. First plan is Opus 5.5 and the fix is Sonnet 5.5, so the fix re-writes the roughly 50k-char director system every time: 1.1M write tokens against 1.1M reads in 14 days (45%). | ~$8 | Run the fix on the same model as the plan, or accept the write. Check quality before changing `director_fix_model`. |
| 2 | AI Drama **writer / writer_revise** | Marked CACHED-OK statically but reads only 8 to 10% in production: about 490k uncached input tokens in 14 days. Prefix probably varies per episode or calls land more than 5m apart. | ~$3 | Find what varies in the system or tools between consecutive calls. Move per-episode content below the breakpoint. If the gap is the issue, use `1h`. |
| 3 | Explainers **analogy_writer** (`generator.ts:545`, `analogy.ts:311`) | Two calls run in `Promise.all` on a cold prefix, so both write and neither reads. The system also varies with the per-topic `hidden` golden set. 70% read today, so partly working. | ~$1 | Fire one call first, then the second. Move the golden set out of the system block. |
| 4 | AI Drama **design_review_*, first_viewer** | 1 to 3% read, about 2M uncached input tokens. Mostly images and per-video content, so little is cacheable. | <$2 | Only the static rubric text is cacheable, and Haiku's 4096 floor may block it. Low priority. |
| 5 | Stories **md-headlines** (21%), **md-final-rank** (2%) | Below-minimum or varying prefix; md-final-rank is under the 512 floor. | <$1 | Verify prefix size. Low priority. |
| 6 | Stories **roa-write / roa-reveal**, drama **sound_design / creative_pass / story_notes** | Writes only, never read: pays the 1.25x premium for nothing. Calls are one per set or episode, so no second request lands in the TTL. | ~$0.3 | Drop `cache_control` where each prefix is used once. Not worth the churn. |
| 7 | Vision extraction and PDF vision (`vision-extraction.ts:157,176`, `pdf-vision.ts:125`) | On `claude-sonnet-5` (1024 floor) the prefixes are only 400 to 900 tokens, so `cache_control` never triggers. Sonnet 5 spend is about $4 per 13 days, all in this family. | ~$1 | Switch to Sonnet 5.5 (512 floor). |
| 8 | Haiku stages (drama integrity, harvest, visuals, design; Explainers picture and wear check; Stories review; revisions interpret; session_b Haiku) | If Haiku 5.5 has the 4096-token floor (docs do not say), their prefixes are too small to cache. Spend is tiny, about $2 per 14 days total. | <$2 | Confirm floor from one real `cache_creation_input_tokens`. No action otherwise. |

## Blind spots (fix first, then re-run this audit)

1. **Text on Screen reels**: `reels.cost_events` has no cache columns, and `b6-web-search` is the biggest stage at $8.37. Add the two columns and pass `cacheUsageFromMessage` through `recordCost` (`lib/reels/repository.ts:973`). Without it nobody can see whether the web-search loop's conversation breakpoint hits.
2. **Explainers `understanding_*`** and **Stories `news-writer` / `news-rerank`** (Opus) record USD but zero tokens, so their cache behaviour is invisible.
3. **Field Notes and Carousels** keep no per-call cost rows.
4. The Cost page (`lib/social-hub/cost-page/caching.ts`) covers only Explainers, Stories and AI Drama (`CACHE_COVERED`). Adding Reels once item 1 lands would close the largest gap.

## One cheap experiment worth considering

5m writes are about $180 of the 13-day bill. Explainers sessions and the AI Drama producer cost the most here. If their consecutive calls are often more than 5m apart, a `1h` TTL (2x write) would trade write cost for reads. I have no gap data to say it pays, so measure the gap between calls on a sample session before changing anything.
