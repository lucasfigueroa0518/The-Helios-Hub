# Survey: text on screen (`reels`) and Explainers

Read-only code survey, 2026-12-10. Source for the MECE merge.

## Text on screen
- One reel = one gpt-image-2 still + words laid over it + one 10 s silent Kling clip + an opening hook effect and its sound. Song is attached by Instagram at publish (choice + two volumes only; plays from its start).
- Data: `reels.idea_copy` (on_screen_copy, caption, call_to_action, hashtags, sources, viewer_stake, full_story_cue), `reels.visual_jobs` (scene prompt, image, grade render), `reels.video_jobs` (clip, motion_prompt record), song picks + mix setting. Files `<id>/reel.mp4`, `raw.mp4` (clean clip).
- Renderer: Python text engine (`helios_text_engine/`, Inter 64px, band 30–62%, ≤4 lines, ≤24 chars/line), ffmpeg overlay + hook filter (`lib/reels/visual/overlay.ts`, `hook.ts`), hook sound mux (24 fps, frame-exact).
- Grades: noir | paper | orange | green (couple to background, QA, Kling and ink). Hook effects: glitch, color_bars, invert, vhs, thermal, blue_screen × timing double|strobe|tail.
- Costs: image ≈ $0.25, Kling 10 s ≈ $0.42, wording re-lay $0.
- Special: word range per bucket, caption ≤2200, 3–5 hashtags, text never shrunk below min, band QA per grade, hook sound tolerances, song rules, reel locks.
- Today can change: on-screen words ($0), photo (≈$0.73), motion (≈$0.45), grade (≈$0.70). Cannot: hook type/timing, song/mix, caption, CTA, hashtags, cue, length.
- Gaps: opening hook effect + sound (new 6.6), full-story cue (1.1), song choice + mix (5.2), CTA / viewer stake / sources (1.6, 1.3), clip length fixed at 10 s.

## Explainers
- Eight fixed beats (opener off by default, quick definition, hand-off, … close). Drawn scenes (world/mechanism looks, grounds, critters, props), HeyGen voiceover, burned-in captions, music bed, foley events, IG caption.
- Data: `explainers.topics`, `jobs` (opener, handoff, cta), append-only `artifacts` (brief, script, storyboard, audio_meta, captions, video, post_caption), settings (voice, music on/off, sfx on/off). Working folder on the social VM (`<jobId>/project/`: BRIEF, SCRIPT, STORYBOARD, voice wavs, word timings, world, frames, bgm, sfx, captions, renders), kept 7 days or until published.
- Renderer: HyperFrames (Chrome + GSAP), 50–65 s. Free deterministic steps: pace (silence cuts), music (style rotation, −16.5 LUFS, fade out), sync + sound (events on words), captions grouping, assemble, transitions (only `cut` passes lint).
- Pipeline: Opus director (script, storyboard) → lint → understanding test → build (TTS → pace → music → scene workers → sound → captions → assemble) → picture check → render → caption. Isolatable today: one scene rebuild, post caption. TTS can generate only missing lines (not wired for revisions). Cap $8 per reel.
- Special: 8 hard minimums (truthful definition, mechanism shown, voice matches picture, hero legible, consistency, ending, nothing broken, no jump cuts), lint rules, analogy truth, picture check, scene redo must not change anything else.
- Today can change: one scene (frames 2–7) via a resumed builder session, post caption. Cannot: voiceover or voice, music, sfx, transitions, length, caption timing, opener/hand-off/close, scene order.
- Gaps: brief concept (term, analogy, lesson frame), code-owned opener/hand-off/CTA banks, world/props/critters and per-frame look, foley vocabulary, caption skin.
