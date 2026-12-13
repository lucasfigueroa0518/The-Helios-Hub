# Survey: Carousels, Last Few Days, AI Events

Read-only code survey, 2026-12-10. Source for the MECE merge.

## Shared
- Renderer `lib/social/render/SlideTemplate.tsx` + drafts; fit/bounds check `lib/social/render/fit-check.ts`; JPEGs `lib/social/overnight/slides.ts`. Used-photo ledger `lib/photos/used.ts`.
- Every revision: guarded UPDATE of render + slide_objects (+ draft/stories/caption), new JPEG key, undo by before/after.

## Carousels (`social.posts`: brief, draft, render, caption, slide_objects)
- Slide fields: headline, body, bodyBottom (span roles narrative|hook|pivot), stat numbers and notes, quote text/by/role, photo caption, sides, artifact (headline/tweet/paper figure/filing excerpt), chartData (bar, trend, flywheel, before/after), altText; layoutVariant, canvas (4), 17 templates (`lib/social/render/buckets.ts`), coverMode bleed|split|logo|icon, photoTreatment, placement, textAnchor, fade, bleedText, panorama spreads; photo url/credit/kind/focus/size/bleed, logo plate, icon.
- Draft: 3 cover options + chosen cover, follow topic, caption.
- Pipeline: jev-scoring → reporter → writer → editor → captioner → fact-checker → mechanical → design (photo chain, layout, canvas, render, review). Whole-story rerun exists; per-slide fact check and photo find exist; captioner rerunnable but not wired to revisions.
- Special: fact-check; quotes and numbers come from brief ids (never freehand); mechanical checks C1–C8 and limits (cover 90, headline 15–45, body 140, caption 2200, no hashtags, ≤2 background slides, credits, no repetition); photo rules (subject in own region, no face under text, logos never cropped, ledger); spreads locked; follow slide code-written.
- Today can change: canvas, headline/body, layout text|image + placement/treatment/bleed, photo swap. Cannot: caption, cover choice, add/remove/reorder, stat/quote/note fields, span roles, crop, fade/anchor, template.

## Last Few Days (`lfd.posts`: stories, render, caption, slide_objects)
- Story: setup, headline, highlight (orange), names (green, by code), body, photo {src, credit, kind, focus}, meme {template, text, position}, optional golden video slide. Slides: cover, N stories, follow (storySpecificLine).
- Cover: photo mosaic (≤6) OR meme OR AI image, + rotating hook with accent. One canvas for the whole post (4 options).
- Caption by code: hook + one emoji recap line per story (Sonnet) + Helios line + Sources + Photos. No hashtags.
- Pipeline: candidates → shortlist → rerank → walk (5–6 stories) → media ladder (video → meme → photo) → news writer + checkFacts → caption lines → AI cover → meme arrange → render + fit → Haiku vision check → videos.
- Special: caps (setup 90, ≤2 setups, highlight inside headline), names by code, fact check vs article, photo reuse rules (post, last 2 posts, ledger), memes shown whole, wording/photo change invalidates a video slide.
- Today can change: setup/headline/highlight/body, crop direction, photo swap. Cannot: cover, follow, memes, color, add/remove/reorder stories, caption.

## AI Events (`ai_events.posts`: hook, look, metro, event_ids, render, caption)
- No model in the pipeline (code only). Look spotlight|glass|daylight|orb (fixed colors, not repeated within 2 posts). Slides: cover, rank slides (pick: when, title, host, place, icon, poster; layout poster|ambient|type; treat ghost|panorama), tease (#1 locked), cta.
- Caption by code: count, #1's trait and day, link, 4–6 hashtags; #1 never named.
- Special: COPY_MAX (title 80, host 36, place 36), no emoji or "!", event facts from ingest only, posters never cropped and ledger-checked, rank order comes from ranking.
- Today can change (free): title/host/place, rank layout/treat, poster swap. Cannot: color/look, cover/tease/cta wording, add/remove/reorder, caption.

## Gaps vs MECE.md
- Spreads / panorama pairing (4.1, 3.3); cover mode and the 3 cover options (4.2); span roles and highlight/name colouring (3.2); follow topic line (1.1); icon fallback (2.5); fade, bleedText, textAnchor (2.4, 3.3); charts and artifacts (2.6).
- LFD: AI cover image, cover hook, memes as picture or cover (2.1, 2.5), golden video slide (2.2), setup line (1.1), caption parts (1.6, 1.3).
- AI Events: the look as a whole-post design (3.x), which events are in the post and their order (4.5 new), event facts locked to the ingest (1.2), panorama numeral (3.3), icon (2.5), metro, hashtags by code (1.7).
