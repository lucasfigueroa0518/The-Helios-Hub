# Revisions audit — 2026-12-13

Five bugs were found by live testing (all fixed and deployed). About 55 more came from a read-only code review of every
revision kit. Items marked **(checked)** were confirmed in the code by hand. The rest are the reviewers' reports, with
file:line, and still need checking before they are fixed.

## A. Breaks the request outright (fails, loops, or dead-ends)

1. **(checked)** Explainers and AI Drama: a caption-only change renders no images. `look` refuses with "render first", `report` refuses with "look first", and the message loops to the 60-call cap and fails. `agent.ts:577`, `:678-683`; `kits/explainers.ts:303`; `kits/reel-ai-drama.ts:362`.
2. **(checked)** AI Drama with no contact sheet shows the model the .mp4 as a picture, and the whole revision fails. This is the same bug fixed today for Explainers. `kits/reel-ai-drama/live.ts:289-291`.
3. A target written as a bare string (`"slide:3"`) is fixed only in `cost`. The tools themselves fall back to the default element. `swap_item` treats it as no target, so it swaps the **whole post**. Fix: normalise once in the agent's dispatch. `agent.ts:472`, `:737`; `toolbox/tools/common.ts:12`; `toolbox/tools/swap_item.ts:28`.
4. Real or AI swap with no unused photo of the round's kind in the pool is a dead end. Fix: keep the same answer, and fall back to the real-photo finder (bank → Commons → NASA, free) or the AI generator (priced). `kits/real-or-ai.ts`; `lib/stories/roa/real.ts`.
5. Wild Card cannot change a picture. `find`/`generate` redirect to `design`, which reuses the same assets. It spends about $0.65 and the picture stays. `kits/wild-card.ts:367`; `wild-card/steps.ts:125`.
6. AI Drama: a scene added with `arrange add` or `split` has no media piece or line, so it can never take a picture or voiceover. The error names a path that doesn't exist. `kits/reel-ai-drama.ts:425-432`.
7. Undo traps:
   - changes made before the agent asked a question have no Undo (`box-state.ts:529`);
   - a later failed or blocked attempt blocks Undo of an earlier real change (`store.ts:479`);
   - "Don't, and undo" on a waiting OK fails silently when the worker undo fails (`box-state.ts:580`, `RevisionBox.tsx:401`).
8. AI Events swap says "Ask the person for a link", but a link outside the week's pool can never work (`kits/ai-events.ts:363`, `:245`). Field Notes accepts http or redirecting photo links, then the render throws (`field-notes/live.ts:63-72`).
9. AI Events: editing a slide's `rank` leaves it pointing at the old event, so later `write`/`find` use the wrong listing (`ai-events/checks.ts:31`).
10. Last Few Days: "put the cover back to mosaic" with a story target fails (`last-few-days.ts:866`). The swap topic must match every word of a headline (`:879`).

## B. Says "done", but the post doesn't change (or the wrong thing changes)

1. **(checked)** Text on Screen "rewrite the hashtags" also overwrites the caption, CTA and viewer stake (`kits/text-on-screen.ts:340-347`).
2. Slides with a custom design (carousels, AI Events, Field Notes) replay the saved HTML. Headline or photo edits report success but the slide redraws unchanged (`carousels.ts:872`, `:883`).
3. Fields the renderer never draws:
   - **Carousels:** `sides`, `artifact`, `chartData`, `photoTreatment`, `lightCanvas`, `post/storyType`, `post/source`. Several are still fact-checked, so a person can fail a check over text nobody sees.
   - **Real or AI:** `backdrop`. Its options also list `cream`, which isn't a real backdrop (`white` is).
   - **Last Few Days:** cover `hook` on mosaic and meme covers.
   - **AI Events:** rank-slide `icon`.
   - **AI Drama:** captions on/off, caption overrides, voice level, loudness, transitions, scene durations.
   - **Both video types:** per-line voice speed (it still charges a re-record).
   - **Explainers:** edits to code-built scenes (opener, hand-off, close), `syncs/*/what`, music change style.
4. Carousel template change to a photo-less layout drops the photo but leaves its credit in the caption (`buckets.ts:80-88`).
5. Morning Download swap drops the frame's custom design layer and video without saying so (`stories.ts:508`).
6. Real or AI focus/crop change leaves the text-avoid box stale, so text can cover the subject (`real-or-ai.ts:93-104`).
7. AI Drama "make a clip" makes a still and reports success, priced as a still (`reel-ai-drama/live.ts:192`).
8. `look`/`view` see at most 8 images, so slides 9-11 of a carousel are never checked. The image counts reported to the agent are counted before images are dropped (`agent.ts:384`, `:506`, `:544`).
9. A `report` can claim changes whose tool calls failed or were rolled back. An unreadable `look` reply counts as a miss ("Partly done" on a correct change). (`agent.ts:571`, `:659`)

## C. Money: wrong price or wasted spend

1. Explainers `write` aimed at a time or an unresolved scene is priced $0.08, but it can rebuild a scene (about $2.90 each) (`explainers/video-kit.ts:708`).
2. Explainers: a scene already stale from an earlier unrendered change is rebuilt but priced $0. `priced()` turns any error into $0 (`video-kit.ts:375`, `:426`).
3. Text on Screen: a grade or prompt edit after a paid `generate` throws away the new still, and it is paid for again (`text-on-screen/fields.ts:93`).
4. Field Notes `write` on a slide added earlier in the same plan is priced $0 (`field-notes.ts:491`). A NaN estimate becomes $0 (`agent.ts:611`).
5. Carousels `find` with a whitespace URL is priced $0, then runs the paid photo chain (`carousels.ts:807`).
6. Real or AI `write` pays for an effort line the Story doesn't draw (`real-or-ai.ts:323`).
7. The OK box can show breakdown lines from an earlier pause next to a new total (`okLines` never cleared) (`agent.ts:640`, `:748`, `:1123`).

## D. Checks that don't run

- Wild Card caption edits are marked fact-checked, but nothing checks them (`wild-card.ts:225`).
- Custom-design text in AI Events and Field Notes is never fact-checked.
- Text on Screen `full_story_cue` (drawn on the video) is not fact-checked.

## Why this many

- The feature is large: 11 types × about 12 tools, each type with its own renderer.
- Tests are offline with scripted, well-behaved model replies (CLAUDE.md), so real model quirks and real data (empty pools, missing sheets) are never exercised.
- Renderers changed after the kits were written (for example, the Real or AI reveal on 2026-12-01), and the kits weren't updated.
- Fallbacks are silent: "$0", "whole post" or "default slide" where a mismatch should stop with a reason.
