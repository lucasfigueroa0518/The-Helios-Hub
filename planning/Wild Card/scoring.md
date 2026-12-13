# Score (step 3)

*Drafted 2026-12-02. Free math, no model. Runs on the ~200 posts that pass the free rules,
keeps the top ~50 for the feasibility check. Slots then pick the final ~15.*

## Decided (Lucas, 2026-12-02)

- **Engagement number:** likes + 3× comments (comments are harder to earn).
- **Freshness:** bonus for posts from the last 7 days; nothing older than 30 days. This also
  handles stale hashtag top posts.
- **Page cap:** at most 3 posts from any one page in the final ~15.
- No quotas in the final ~15 (2026-12-04): the ring minimums, the search-lane quota and the reel cap
  were dropped. The 15 are the most usable posts, score breaking ties. Love pages get +5 points (lowered from +10 after the dry run, 2026-12-04).

## Dry run (2026-12-04)

Free run on the 55 kept pages' cached posts:
[Wild Card Score Test](https://claude.ai/artifact/NozT6WdMzgLUSbVzyt9Zv9). Lucas's calls after
the first version: love bonus lowered (+10 → +5), the cut widened from top 40 to top 50.

## Lucas's concerns and the answers

1. **"2× the median is too high a bar."** Dropped. There is no hard bar anymore: every post
   gets a 0–100 score and we take the top ~50. The only floor is the page's own median: a
   post worse than that page's normal is never picked. Roughly, a post in the page's top
   third scores well.
2. **"Could hashtag tops be stale?"** Yes. Meta's top posts for a hashtag can be weeks old and
   show up night after night. Each one carries a date, so the 30-day cutoff removes old ones,
   and Collect's dedupe means a post already seen is never scored twice.
3. **"How is the 0–100 conversion tuned?"** See below.

## The math

**a. Work in log space.** Engagement is heavy-tailed: one post at 500k likes next to a page's
usual 20k would swamp everything. Taking the log makes "10× normal" and "2× normal" sit on a
sensible scale.

**b. Compare each post to its own baseline, using a robust spread.**

| Source | What's compared | Baseline |
|---|---|---|
| Watchlist | log(engagement) | That page's last ~25 posts (Meta gives these free) |
| ScrapeCreators | log(engagement ÷ followers) | Rolling 30-day pool of that search lane |
| Meta hashtag tops | log(engagement) | Rolling 30-day pool of that hashtag (#ai and #nerdhumor differ in size) |

Score = robust z = (post − baseline median) ÷ (1.48 × MAD). MAD (median absolute deviation)
ignores outliers, so one viral post doesn't distort a page's "normal". A page that's always
consistent rewards a small jump; a page that swings wildly needs a bigger one, which is fair.

**c. Pull thin evidence toward the middle.** A page with only 6 posts, or a hashtag pool on its
first night, can't tell a fluke from a hit. The z is shrunk by n ÷ (n + 10), where n is the
baseline size: 25 posts keep ~70% of the signal, 6 posts keep ~40%.

**d. Turn z into 0–100** with the normal curve, so 80 means "better than ~80% of what that
source usually gives". Every source then sits on the same scale.

**e. Add-ons:** freshness bonus (+5, last 7 days), love pages +5, then rank.

**f. Posts under 24 hours old wait a night.** They aren't cut. Their likes are still climbing, so
comparing them with settled posts would underrate the freshest ones. They're scored the next
night, still well inside the 7-day fresh window.

## Tuning (how we know it's right)

- **Before launch, free:** run the math on the 84 page profiles already cached from the page
  picks (no API calls, $0) and show Lucas the top 50 next to what got cut. He eyeballs whether
  the winners look like winners.
- **After launch:** every score is logged. After ~2 weeks of Lucas's thumbs up/down in the
  taste bank, check whether the score predicts his thumbs. Then refit the knobs: the comments
  weight (3×), the shrink constant (10), the freshness bonus, and source weights.
- No knob is changed on feel alone; each change is checked against the logged thumbs.
