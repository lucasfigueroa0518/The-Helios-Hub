# Survey: Field Notes and AI Drama Reels

Read-only code survey, 2026-12-10. Source for the MECE merge.

## Revisions today
- Field Notes: none (no description in `lib/revisions/registry.ts`; box hint says "takes no revisions yet").
- AI Drama: caption only (`lib/reel-ai-drama/revisions.ts`, writes a `post_caption` artifact, $0).

## Field Notes (`field_notes`, carousel stills)
- Data: `field_notes.posts` (`slides` jsonb: kind cover|tip|follow, photoId, blocks {role headline|body|hand, text, region, fill, darken}; `caption`; `tip_ids`; `render_version`; `slide_objects`). Tips in `field_notes.tips`, photos in pool + `media_library.photos`.
- Caption is built by code from each tip's `name` and `tryIt` + Helios line + fixed hashtags (`lib/field-notes/caption.ts`).
- Renderer: `lib/field-notes/render/` (layout, SlideView, Playwright). Size ladders, darken cap 0.45, white text only, block shift ≤15%, handwritten label. Reframe exists but unused.
- Pipeline: writer → cut-only editor → fact gate (numerals and code spans must be in source; model claim check) → photo pick → render, ≤3 photo swaps. No single-post rebuild today.
- Special: cover photo must be `people` with a detected face; photo rest 8 posts + 20-day ledger; readability (no calm region → swap photo); 3–6 tips; 2–10 slides to publish.
- Gaps: tip `name`, `tryIt` (caption-only words); hand labels and fixed cover/follow text; tip-to-slide binding; photo kind rule for the cover.

## AI Drama Reels (`reel_ai_drama`, 9:16 video, HyperFrames)
- Recipe is spread across artifacts: `writer_draft` (rungs of lines, on-screen text, pause_after, pronounce, close_question), `director_plan` (per frame: ground, style, pieces with treatment/crop/place and word anchors, labels, speech bubbles, marks, arrows, camera move, sounds, music start|change|drop|hold|end; hook template), `touches.json`, `inventory`, `sound_cues.json`, `audio_meta.json` (word timings), `post_text` / `post_caption`, video file.
- Job folders are swept 1 day after finishing, so a scene edit must rebuild the workspace from artifacts + bucket files.
- Renderer: kit in `explainers/reel-ai-drama/kit`; `lib/reel-ai-drama/render/` (voice HeyGen, sound design, compile per frame, assemble, render, loudness). Settings: target 60 s, max 80 s, hook 1.5 s, voice tempo 1.12.
- Pipeline: pick → reporting/harvest → writer → story editor → cutouts → director → wishes → writer revise → facts check → voice → integrity check → make images → sound design → compile → assemble → creative pass → render → first viewer + design review → deliver. Costly parts: Opus calls, image makes, TTS, long renders. Per-reel cap $10.
- Special: fact sheet rules (2 sources for key claims, unverified quotes never verbatim), integrity check (picture shows what the line says), real verbatim headlines for hooks, face rules, 20-day reuse, cutout grades, pieces depend on each other (removing one removes dependents), compile → plan-carried → breakage checks.
- Gaps: pronunciation map; brand close + spoken question; treatments (photo, cutout lift, collision, page, map, board, whiteboard, newspaper); ground/texture/style; marks, arrows, speech bubbles; 8 hook templates; music cue verbs and swells, sfx stingers/ambience/foley; word-anchored timing; no cover field.
