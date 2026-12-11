# Feasibility filter

> **2026-12-04:** step 4 below is superseded by `usability-judge.md` (feasibility is now part of
> judging whether a post is usable). The free rules (step 2) and the unsure watch still stand.

*Drafted 2026-12-02 from Lucas's rules. Runs every night between Collect and Interpret.
Its job: only posts the agent could actually make at a high mark reach the taste bank.*

## Lucas's rules (his words, lightly cleaned)

- Reels over 10 seconds in duration are out.
- Any reel with on-camera dialogue (a person speaking, carrying the reel) is out.
- Faceless is fine. We have ElevenLabs with Lucas's voice trained on it, through our API.
- A post must be made up only of feasible assets:
  - Text
  - Illustration
  - Real images we can use from our photo bank or photo finder
  - AI-generated images (we have an image-gen API)
  - Logos
  - Animation (the Explainer animation system, adapted to the context)
  - AI tips or knowledge an LLM can provide, or that we already have scraped in the repo
  - A visual we can easily screenshot from the original post, such as a tweet
  - Memes, as long as we're confident we can provide the meme. If we can grab the meme
    format, great. If we can't, or it doesn't exist in our repo, it's not feasible.

## Order: cheapest first (decided by cost)

Scoring is free math on numbers we already have. The feasibility check that needs a
model is the only paid part. So the free half of the filter runs first, then scoring,
then the paid half on the survivors only.

| Step | What runs | On how many posts a night | Cost |
|---|---|---|---|
| 1. Collect | All sources | ~300 | ScrapeCreators credits only |
| 2. Free rules | Metadata checks (below) | ~300 | Free |
| 3. Score | Standout math | ~200 left | Free |
| 4. Feasibility check | One small vision-model call per post | Top ~50 | ~$0.13–0.25 (estimate) |
| 5. Slots | Pick the ~15 most usable (≤3 per page, no quotas) | ~20–30 left | Free |
| 6. Interpret | Full read of why it worked | ~15 | ~$0.20–0.40 |

Running the vision check on all ~300 posts first would cost roughly 5–8× more for the
same result.

## Step 2: free rules (code, no model)

| Rule | How it's checked | Notes |
|---|---|---|
| Reel longer than 10 s → out | `video_duration` (ScrapeCreators returns it). Meta watchlist posts have no duration field, so we download the file (we save it anyway) and read its length locally. | No file (licensed audio) means no duration → out. |
| Video slides inside a carousel follow the reel rules | Same duration check per slide | *Claude's addition.* |
| Paid partnerships and ads → out | `is_paid_partnership` / `is_ad` flags | *Claude's addition.* Their numbers are bought, not earned. |
| Likes hidden → can't be scored | Missing like count | Falls back to comments only, or out. |

Photos and carousels always pass step 2.

## Step 4: feasibility check (one cheap vision call per post)

A small vision model looks at the post: the image or every carousel slide, plus 3 frames
for a reel, and the caption. It answers in a fixed form, with no free-text judgement.
Code then makes the call from those answers, so the rule lives in code, not in the
model's mood.

**The model reports:**
1. **Person on camera speaking and carrying it?** yes / no. Yes → out.
2. **Asset inventory:** every visual element, each tagged as one of:
   `text` · `illustration` · `real_photo` · `ai_image` · `logo` · `animation` ·
   `screenshot` · `meme_template` · `other`.
   Any `other` → out (live-action footage we can't get, people filming themselves,
   physical product demos, complex 3D…).
3. **Real photos:** what each one shows (e.g. "a public figure on stage", "a GPU",
   "someone's kitchen"). Code asks the photo finder whether it can supply one like it.
   If it can't → out.
4. **Meme:** the template's name. Code checks it against our 60 approved templates
   (`lib/memes/catalog.ts`, by Imgflip ID) and Imgflip's free top-100 list.
5. **Personal post?** (the creator's own life, face, home, day). Not rejected:
   routed to the "Ask us" lane instead.
6. **Screenshot:** what the screenshot is of (a tweet, a headline, an app screen) and
   whether the original is public.

**Rules that fail closed:** if the model is unsure about anything, the post is out. A good
post we skip costs nothing; a brief we can't make wastes the night.

**Every rejection is logged with its reason,** so you can check the filter is fair.

Prompt caching: the rules and the output form are the same every call, so they sit in a
cached prefix; only the post images change.

## Watching the "unsure" rate (Lucas, 2026-12-02)

Lucas's worry: the model may be unsure too often and throw away good posts. So "unsure"
is its own rejection reason, never mixed in with the clear rejections.

- The form lets the model answer `unsure` on any question; code counts those posts apart.
- Each night's run records: posts checked, passed, rejected (by reason), and rejected
  as unsure.
- If unsure rejections pass **20% of posts checked**, the run is flagged (yellow) in the
  hub with that night's unsure posts listed, so Lucas can see what's being lost.
- Fixes, if it stays high: tighten the asset-tag definitions in the prompt with examples
  from the logged unsure posts, or send unsure posts to a second look. Never quietly
  let unsure posts through.

## Decided (Lucas, 2026-12-02)

1. Meme template on Imgflip but not in our 60-template catalog: **feasible, flagged** for
   Lucas in the review queue.
2. Claude's two additions **kept**: paid partnerships and ads out; video slides inside
   carousels follow the reel rules.
3. **If unsure, it's out**, with the unsure rate watched (above).
