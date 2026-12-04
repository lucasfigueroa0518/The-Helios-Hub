# Where the Wild Card agent finds real posts: all the options

*Researched 2026-12-02 by two agents that only read the web (no sign-ups, no paid calls).
Prices and limits are as their pages showed that day. Anything that couldn't be checked
is flagged in §9. Feeds into IDEA.md §4 ("Where its taste comes from").*

**Bottom line:** the recommended mix costs about **$0.15–0.30 a day** in source fees, far
under the $5 budget. The backbone is free official Meta data. One cheap paid scraper adds
trending reels from all of Instagram. Free editorial feeds cover formats, sounds, memes
and AI topics.

**One idea both researchers landed on:** "high performing" should mean **an outlier for
its own account**, a post that beat that creator's usual numbers, not just big raw
numbers. That's what makes a post worth mimicking rather than just famous.

Assumed scale: a few hundred posts scanned a day (~9k a month).

---

## 1. Instagram, official Meta (free)

We already have a Meta app, an IG Business account ID and a user token in `.env.local`.

| Source | What you get | How you search | Limits & risks | Fit |
|---|---|---|---|---|
| **Business Discovery** ([doc](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery)) | Any public Business/Creator account: followers, and per post likes, comments, **Reel views** (since 2025-06), media URL | By username only (a watchlist) | Business/Creator accounts only. Media URL dropped for copyrighted audio. Rate limit not documented. No ban risk. | **High** |
| **Hashtag search: `top_media` / `recent_media`** ([top](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-hashtag/top-media), [recent](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-hashtag/recent-media)) | Caption, likes, comments, media type, media URL, permalink, date. **No views, no username.** | Hashtag (recent = last 24 h) | 30 unique hashtags per rolling 7 days. Needs the "Instagram Public Content Access" feature. Reels reportedly join `top_media` on 2027-02-16 (re-check). | Med |
| **`/ig_audio` trending sounds** (changelog, 2026-06-01) | Trending original sounds and licensed music, with IDs | No query returns trending | Facebook Login apps only. ~30 items, no paging (reported). | Med (sounds only) |
| Professional Dashboard trending audio, Edits app "Inspiration" tab | Top sounds, reels using them | Manual, in the app | No API | Low (manual reference) |
| Meta Content Library + API ([page](https://transparency.meta.com/researchtools/meta-content-library)) | Posts with views, reactions, shares | Keyword | Academic / non-profit researchers only. **We don't qualify.** | None |
| Meta Ad Library API ([doc](https://developers.facebook.com/docs/marketing-api/reference/ads_archive/)) | Ad creatives | Keyword / page | Outside the EU it covers only political and issue ads. Ads, not organic posts. | Low |

## 2. Instagram, paid scraper APIs

All of these scrape while logged out, from their own servers, so our accounts carry no risk.

| Source | What you get | How you search | Cost at our scale | Limits & risks | Fit |
|---|---|---|---|---|---|
| **ScrapeCreators** ([trending](https://scrapecreators.com/instagram/endpoints/trending-reels), [search](https://scrapecreators.com/instagram/endpoints/search-reels)) | 20 IG endpoints incl. **Trending Reels (last 7 days)**, reels keyword search, hashtag posts, reels by audio, **transcripts** | Trending, keyword, hashtag, audio, account | $47 for 25k credits, never expire (~$0.05–0.10/day). 100 free credits. | Keyword search goes through Google's index (best effort). Per-endpoint credit cost not listed. | **High** |
| **HikerAPI** ([pricing](https://hikerapi.com/pricing)) | Hashtag top/recent/**clips**, reels/music search, user clips, track info | Hashtag, keyword, audio, account | $0.60–1.00 per 1k requests, pay as you go (a few cents a day). 100 free. | Built on the private mobile API. You pay for failed calls too. | **High** |
| **Apify `apidojo/instagram-hashtag-scraper`** ([actor](https://apify.com/apidojo/instagram-hashtag-scraper)) | Likes, comments, plays, owner, caption, date | Hashtag or keyword | $0.016 per query incl. 60 items (~$0.10/day) | Rated 3.4. No top/recent sort. | Med-High (cheapest) |
| **Apify `apify/instagram-scraper`** ([actor](https://apify.com/apify/instagram-scraper)) | Full post data incl. **views and plays**, music, owner | Hashtag, profile, place, URL | $2.30–2.70 per 1k (~$0.75/day). $5 free credit/month. | Rated 4.7, 74k users. Solid. | Med-High |
| Apify hashtag / reel scrapers ([hashtag](https://apify.com/apify/instagram-hashtag-scraper), [reel](https://apify.com/apify/instagram-reel-scraper)) | Plays, shares, music; reel transcripts (paid extra) | Hashtag (recent only) / profile and URL | $2.30–2.60 per 1k | Hashtag actor rated 3.5 | Med |
| Bright Data ([product](https://brightdata.com/products/web-scraper/instagram)) | Likes, Reel views, comments, hashtags | URL-based | $0.75–1.50 per 1k (prices conflict) | Hashtag/keyword discovery unclear | Med |
| SociaVault ([pricing](https://sociavault.com/pricing)) | "Instagram API" | Unknown | $29 for 6k credits | Endpoints not verified | Low-Med |
| RapidAPI Instagram APIs | Varies by vendor | Varies | ~$20–28/month tiers | One-person APIs that change often | Low-Med |
| EnsembleData ([pricing](https://ensembledata.com/pricing)) | Posts, reels, hashtags, music | Hashtag, account, music | **From $100/month** | Over budget | Low |
| Data365 ([pricing](https://data365.co/pricing)) | Profiles, posts, hashtags | Unclear | **From €300/month** | Over budget | Low |

## 3. Instagram, open-source tools

| Tool | Notes | Fit |
|---|---|---|
| **yt-dlp** ([releases](https://github.com/yt-dlp/yt-dlp/releases)) | Downloads one reel by URL, logged out. No search. Fragile, but useful to fetch the media file when an API omits it. | Med (downloader only) |
| instaloader ([PyPI](https://pypi.org/project/instaloader/)) | Maintained. Profiles work logged out; **hashtags need a login**. Strict limits on cloud IPs. | Low |
| instagrapi ([PyPI](https://pypi.org/project/instagrapi/)) | Full private API, login required, high ban risk. Its own docs point production users to a hosted provider. | Low |
| gallery-dl | Instagram needs cookies, i.e. a logged-in account. | Low |

**Terms of service:** a 2024 district-court ruling (Meta v. Bright Data) held that
logged-out scraping of public data doesn't breach Meta's terms. Logged-in scraping does.
**Rule: never point a scraper or cookie at the Helios account.**

## 4. Viral and outlier tools across platforms

| Source | What you get | Access | Cost | Fit |
|---|---|---|---|---|
| **ShortsIntel** ([guide](https://shortsintel.com/guides/instagram-reels-research)) | **Outlier score** for IG Reels, TikTok and Shorts (reel vs. its creator's median), keyword/hashtag lookups returning top 10 reels, reel analysis. Last 30 days. | REST API + MCP | Prepaid: 1,000 credits = $1. Lookup $0.003, analysis $0.023 (~$0.08/day). 1,000 free credits. | **High** (unknown vendor, test first) |
| **Virlo** ([pricing](https://virlo.ai/pricing)) | Outliers, "Trends to copy", creator tracking | UI + API (unclear if the API works on Starter) | $49/month (~$1.60/day) | High, if the API works |
| Sandcastles ([site](https://sandcastles.ai)) | Viral outlier videos on IG, TikTok, Shorts + transcripts and hooks | UI; MCP on Pro; API only on $499/mo | $49/month Pro | High, but pricey for us |
| **YouTube Data API `search.list`** ([doc](https://developers.google.com/youtube/v3/docs/search/list)) | AI Shorts from the last N days, sorted by views; stats via `videos.list` | Official API | Free (100 searches a day) | Med-High |
| TikTok Creative Center ([help](https://ads.tiktok.com/resources/help/article/creative-center)) | Trending hashtags, top ads, likely songs and creators | UI only; automating it = scraping | Free | Med (formats and sounds transfer) |
| Threads keyword search ([doc](https://developers.facebook.com/docs/threads/keyword-search)) | Public posts by keyword, TOP or RECENT | Official API, needs app review | Free, 2,200 queries a day | Med (no like/view counts listed) |
| X API ([pricing](https://docs.x.com/x-api/getting-started/pricing)) | Posts and search; viral AI demos often start here | Pay per use | $0.005 per post read (100 a day ≈ $0.50) | Med (eats budget) |
| Reddit API | Top posts in r/ChatGPT, r/OpenAI, r/singularity… | OAuth; new apps need approval; commercial use needs a contract | Free tier (reported) | Med (topics, memes) |
| Bluesky Jetstream ([doc](https://bsky.network/docs/jetstream/)) | Raw post firehose | Free WebSocket | Free | Low (no counts, small AI audience) |
| Google Trends API ([doc](https://developers.google.com/search/apis/trends)) | Search interest over time | Alpha, apply | Free | Low-Med (timing, not taste) |
| Foreplay ([api](https://www.foreplay.co/api)) | 100M+ paid ads with hooks and transcripts | API | Plan price unverified | Low-Med (ad hooks only) |

## 5. Formats, sounds and memes

| Source | What you get | Access | Cost | Fit |
|---|---|---|---|---|
| **Later Reels trends** ([page](https://later.com/blog/instagram-reels-trends/)) | IG-native weekly trend recaps with audio links and how-to | Web page + newsletter | Free | **High** |
| **Ramdam IG trends** ([page](https://ramd.am/blog/trends-instagram)) | Embedded example posts, how to use each trend, audio | Web page | Free | **High** |
| **Imgflip API** ([doc](https://imgflip.com/api)) | Top 100 meme templates by use in the last 30 days | Free API, no key | Free | Med (pairs with our meme generator) |
| Know Your Meme | Trending and newsworthy memes | UI only | Free | Med |
| SocialBee weekly trends | Weekly page (last updated Oct 2026) | Web page | Free | Low |

## 6. What's hot in AI (the topic layer)

| Source | What you get | Access | Cost | Fit |
|---|---|---|---|---|
| The Neuron, The Rundown, TLDR AI | Daily AI news and tools | Neuron has RSS; others have archives | Free | Med-High |
| Hacker News API ([doc](https://github.com/HackerNews/API)) | Top and best stories | Free API, no rate limit | Free | Med |
| Hugging Face Trending Papers ([page](https://huggingface.co/papers/trending)) | Most upvoted AI papers | Page + email digest | Free | Med |
| Social Media Today | IG and Threads feature news (platform changes) | RSS | Free | Med |

The hub's own scored top news already covers much of this layer.

## 7. Already connected (worth a look, not researched)

Our Higgsfield connector lists tools named `tiktok_music_trending`, `virality_predictor`
and a "viral" presets catalog. Unverified what they return or cost.

## 8. Skip

Enterprise listening suites (Brandwatch, Talkwalker, Sprout, Dash Social, HypeAuditor:
custom or demo-only pricing), Exploding Topics and Glimpse (no useful API), Modash ($10k/yr),
Social Blade (accounts, not posts), TikTok Research API and Meta Content Library
(academic only), pytrends (archived Apr 2025), Trendpop and Pentos (domains down),
Hugging Face / Kaggle social datasets (small, stale or synthetic), logged-in
open-source scrapers.

---

## Recommended mix

| Layer | Source | Est. cost/day |
|---|---|---|
| **Niche posts to mimic** | Business Discovery on a watchlist of ~100–150 AI pages (tips, news, memes, tech education); score each post against its account's normal | Free |
| **Niche hashtags** | `top_media` on a rotating set of ≤30 hashtags a week | Free |
| **All of Instagram** | ScrapeCreators Trending Reels + reels keyword search + transcripts (HikerAPI as cheaper fallback) | ~$0.05–0.10 |
| **Outliers across platforms** | ShortsIntel keyword lookups + a few reel analyses | ~$0.08 |
| **Free backstop** | YouTube `search.list` for AI Shorts, last 7 days, by views | Free |
| **Formats and sounds** | Later + Ramdam weekly, `/ig_audio` for sounds | Free |
| **Memes** | Imgflip `get_memes` + Know Your Meme trending | Free |
| **AI topics** | Hub top news + The Neuron RSS + HN + HF Trending Papers | Free |
| **Media files** | yt-dlp (logged out) when an API omits the file; study, never repost | Free |
| **Total** | | **~$0.15–0.30** |

Add later if needed: Threads keyword search (after app review), Reddit (after approval),
X in small doses, Virlo if ShortsIntel disappoints.

## Setup only Lucas can do

- Sign up for ScrapeCreators, HikerAPI and ShortsIntel (each has free credits to test).
- Check our Meta app has the **Instagram Public Content Access** feature for hashtag
  search; request it if not. Threads keyword search needs its own app review.
- Pick the first watchlist of niche AI accounts (or let the agent propose one for approval).

## 9. Could not verify

- `/ig_audio` doc page returned 404; details come from the changelog and a snippet.
- The 2027-02-16 Reels-in-`top_media` date: re-read the official page before relying on it.
- Business Discovery rate limits aren't documented.
- ScrapeCreators per-endpoint credit costs; a tutorial's "$10 for 5k" conflicts with the
  homepage's "$47 for 25k".
- HikerAPI field names; Bright Data's price ($0.75 vs $1.50 per 1k).
- ShortsIntel: one guide page read only; unknown vendor, IG data almost certainly scraped.
- Virlo: unclear whether the API works below Enterprise.
- TikTok Creative Center pages are JS-rendered; no live data seen.
- Reddit pages blocked the fetch; limits come from vendor blogs.
- YouTube: whether `videoDuration=short` (<4 min) isolates Shorts.
- Mosseri reportedly said Instagram's Muse AI agent can help with trend discovery; no details found.

---

## 10. Follow-ups (Lucas's questions, 2026-12-02)

### Does Babson make us eligible for Meta Content Library?

**Babson qualifies as an institution. This project very likely doesn't.**
- Applicants must be affiliated with a qualified institution: degree-granting,
  not-for-profit, dedicated to education and research
  ([Meta: get access](https://developers.facebook.com/docs/content-library-and-api/get-access),
  [FAQ](https://developers.facebook.com/docs/content-library-and-api/support/faqs)).
- Applications go through ICPSR (4–6 weeks), and **the institution itself signs a Data
  Use Agreement** with ICPSR, recertified yearly
  ([ICPSR](https://www.icpsr.umich.edu/sites/somar/meta-content-library)). Babson would
  have to sponsor it, in practice through a faculty-backed study.
- The research must be scientific or public-interest and **free of commercial interest**
  (per a university guide quoting the requirements). The page subtly advertises Helios,
  so it fails this test.
- The library is a research tool used inside a secure environment, not a feed to pipe
  into a production posting agent (from memory; confirm in the application guide).
- A genuine Babson study of "can an AI run a page" could apply, but its data couldn't feed
  Helios's agent.

### Official Meta API rate limits

- Business Discovery and Hashtag Search use **Platform rate limits**, not the
  impression-based Business Use Case limits that cover other Instagram endpoints (per a
  Meta overview page; [rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)).
  Platform limits are roughly 200 calls per hour per user of the app.
- A 150-account watchlist is ~150 Business Discovery calls a day (one call per account,
  latest posts included), far inside that.
- Hashtag search: 30 unique hashtags per rolling 7 days per account, up to 50 results a page.
- Third-party guides disagree on the exact formula (4,800 × impressions vs. 200/hour).
  At build time, read the live usage from the `X-App-Usage` /
  `X-Business-Use-Case-Usage` response headers instead of trusting either.

### Formats other than reels

- **Business Discovery returns every post type** on a watched account: single photos,
  carousels (each slide via `children`) and videos/reels, each tagged by
  `media_type` (IMAGE / VIDEO / CAROUSEL_ALBUM). Likes and comments come for all of them.
  **Views come only for reels.** Saves and shares are never public for other accounts.
- **Hashtag `top_media` is already non-reel today:** photos, carousels and feed videos.
  Reels reportedly join it on 2027-02-16.
- **Stories:** the official API can't read other accounts' stories. Only private-API
  scrapers (e.g. HikerAPI) can, and stories vanish after 24 hours, so they'd need daily
  pulls. Not verified.
- For photos and carousels, "outlier" = likes + comments compared with that account's
  usual, and with its follower count.

### ScrapeCreators vs. HikerAPI vs. ShortsIntel

| | ScrapeCreators | HikerAPI | ShortsIntel |
|---|---|---|---|
| **What it is** | Raw-data scraping API for many platforms | Raw-data API for Instagram only, built on Instagram's private mobile-app API by the instagrapi author | An analysis service, not a scraper you control |
| **What you get** | Posts as JSON; you rank them yourself | Posts as JSON; you rank them yourself | Pre-ranked short videos with an outlier score and a written reel analysis |
| **Formats** | All via user and hashtag posts; its standout "Trending Reels" is reels only | All IG formats incl. carousels and (reportedly) stories, comments, music | **Short video only** (Reels, TikTok, Shorts). No carousels or photos |
| **Standout** | Trending Reels (last 7 days), transcripts, other platforms in one API | Widest IG coverage, cheapest per call | Does the "beat its own creator's normal" math for you |
| **Price** | $47 for 25k credits, never expire | $0.60–1.00 per 1k requests, pay as you go | ~$0.003 per lookup, $0.023 per analysis |
| **Watch-outs** | Keyword search goes through Google's index; credit cost per endpoint not listed | Can break when Instagram changes its app; you pay for failed calls | Unknown vendor; its IG data is almost certainly scraped |

**If reels matter least:** HikerAPI moves ahead of ScrapeCreators as the paid source
(better carousel, photo and story coverage), and ShortsIntel drops to optional.
Business Discovery plus hashtag `top_media` (free) already cover photos and carousels
well.

### Exactly what Business Discovery gives per post (checked 2026-12-02)

From the [Business Discovery page](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery)
and the [IG Media reference](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media) (v27.0).

| Available | Not available |
|---|---|
| id, shortcode, permalink, timestamp, username | saves, shares, total views |
| caption, alt_text | owner, insights, the comments themselves |
| media_type (IMAGE / VIDEO / CAROUSEL_ALBUM), media_product_type (FEED / REELS), is_shared_to_feed | anything from age-gated accounts |
| **media_url** (the file), thumbnail_url (videos) | captions keep no "@" mentions |
| like_count, comments_count, total_like_count, total_comments_count, reposts_count | |
| view_count (reels), media_audio_type (videos) | |
| children (carousel slides: their own media_url and media_type; no caption, counts or permalink per slide) | |

**Gaps in the actual media:**
- **media_url is left out** for videos with licensed audio (including Instagram's audio
  library), copyright-flagged videos, and reels whose owner turned off downloads. Meta
  says to fall back to permalink or thumbnail_url. Many trending reels use library audio,
  so expect gaps there. Photos and carousel images aren't affected.
- Likes (and comments, views, reposts) are missing when the owner hides them.
- Not confirmed on these pages: how long media_url links last (assume they expire; save
  files right away), posts per call, and paging.

### HikerAPI: track record (checked 2026-12-02)

- **Who:** an unofficial Instagram API ("Unofficial Instagram REST API"). No company name
  or founder is published. Its changelog starts 2023-09. It's very likely run by the
  instagrapi maintainer (subzeroid: 7.2k GitHub stars, MIT); not confirmed.
- **Uptime (self-reported, 90 days):** 99.79% overall; Instagram backend 98.81%.
- **Yes, it breaks when Instagram changes things.** From its own changelog:
  - **Hashtag feeds broke on 2026-11-10 and those routes are now retired (410).**
  - **Keyword search went empty on Nov 7–13 and was retired too.**
  - A related-profiles route was retired 2026-11-13.
  - A 2025 followers outage took ~6 weeks to fix (Mar 11 → Apr 25). Smaller fixes landed
    within days.
- **Billing:** charges for 200/403/404 responses; not for 5xx or retired (410) routes.
- **No SLA** on fix times.

**What this changes:** HikerAPI is good for pulling a given account's posts, stories and
media, but **it no longer does hashtag or keyword discovery**, the part we'd most need a
paid source for. Every private-API source carries this risk; the official Meta API
doesn't.

### ScrapeCreators: still working? (checked 2026-12-02)

- **No sign of the Nov 10 break.** Its [changelog](https://scrapecreators.com/changelog)
  and [status page](https://scrapecreators.com/status) show no hashtag or search incident;
  status reads "All systems running normally". Last incident: Instagram profile/posts,
  Oct 14–15, 2026.
- **Why it likely survived:** its [hashtag endpoint](https://docs.scrapecreators.com/v1/instagram/search/hashtag)
  doesn't read Instagram's hashtag feed. It finds **Google-indexed public posts** with
  that exact hashtag ("not a complete hashtag feed"). Less complete, but not hit by
  Instagram's change.
- **Formats:** `media_type` = all or reels. Photos and carousels were restored Oct 27.
- **Metrics:** likes and comments per post; **no view counts on search results since Aug 19, 2026**.
- **Other Instagram endpoints (20 total):** reels keyword search (v2; outages Mar 4 and
  Jun 28, 2026), trending reels, user posts and reels, single post, highlights (not live
  stories), transcripts.
- **Cost:** 1 credit per request for most endpoints; $1.88 per 1k (Freelance) down to
  $0.99 per 1k (Business).
- **Who:** founder Adrian Horning, bootstrapped, founded 2022, a very small team
  ([about](https://scrapecreators.com/about)). Claims 99.9% uptime and a 98.2% success
  rate (self-reported, no method given).

### Why discovery (hashtag/keyword search) matters, and how much

- **The watchlist only shows accounts we already know.** That covers "our niche" (§4)
  well.
- **Discovery is for everything else:** "all of Instagram" trends, new formats from
  accounts outside the niche, and new niche accounts worth adding to the watchlist.
- **It isn't required for v1.** The watchlist (free) plus editorial trend feeds (free)
  can carry v1. Discovery can be added later when the ideas start to feel repetitive.
- **Cheapest discovery path:** Meta's free hashtag `top_media` for photos and carousels,
  plus ScrapeCreators hashtag search as a paid extra at about $0.002 per search.

## Access check (2026-12-04, at build)

- **Business Discovery works** on our app (tested on @duolingo): followers, per-post likes,
  comments, type and timestamp come back. Watchlist pulls are free.
- **Hashtag search is blocked:** Meta answers "(#10) To use 'Instagram Public Content Access',
  your use of this endpoint must be reviewed and approved by Facebook." Until the app passes that
  review, the 20 niche hashtags run through ScrapeCreators' hashtag search instead (~20 credits
  a night).
- **ScrapeCreators:** 16 credits left; a full night needs ~150. The 25k pack is still to buy.
