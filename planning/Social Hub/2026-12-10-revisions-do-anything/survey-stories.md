# Survey: Stories-format types (Morning Download, AI Trivia, Real or AI?)

Read-only code survey, 2026-12-10. Source for the MECE merge.

## Shared
- Data: `stories.sets` (payload jsonb) + `stories.frames` (seq, role, template, backdrop, copy, photo, media image|video). Files `sets/<setId>/NN-role.jpg|mp4`. Types `lib/stories/render/types.ts`.
- No IG caption, hashtags or stickers exist for Stories (publish/meta.ts posts media only).
- Render stage `lib/stories/render-stage.ts`; checks in `render/render.ts` (fonts, images, safe zones 250/340, contrast, text fit), Haiku review may change only backdrop, crop, drop_photo.

## Morning Download (`stories`)
- Frames: opener (date, count, 3-line `promise`, blurred `peek`), 2–5 story frames (headline "lead. body", source {verb,name}, photo {src, credit, kind, focus, contained}, optional band video {path, seconds, tier, fit crop|blur|vertical}), fixed closer.
- Backdrop: black|white|orange|green, rotated. Variants: story `photo` or `type`.
- Video frames: band clip with its own audio; no music or voiceover.
- Special: checkFacts (Haiku) vs article, headline ≤260 chars; used-photo ledger, size floor, band fit, credits, logo never cropped; safe zones; story repeat rules.
- Revisions today: photo, wording (headline only), color (backdrop), layout (crop direction); only while `ready`; no new clip on a video frame; opener/closer words refused.

## AI Trivia (`ai_trivia`)
- Two video frames (question 10 s, answer 5 s), black, no photos. Copy: question, 3 options, correct, answerLine, critter direction, opponent {label, picked}.
- Fixed: 30 fps, timings, one master audio track, size steps, seam between clips, sign text.
- Special: trivia-check fact check (web), copy rules, char limits (110 / 32 / 120), 3 options, seam.
- Revisions today: none (refused, "Regenerate the set").

## Real or AI? (`real_or_ai`)
- 4 stills: question/reveal × 2 rounds. Photo = screened candidate image with focus; subject rect; reveal truth, line, proof (≤60), cta pill on last reveal; payoff/receipt stored but not drawn.
- Special: 50/50 truth draw, screen rejects, image never swapped by review, no credit on question photo, text off the subject, line ≤10 words, no "!" or emoji.
- Revisions today: none (refused).

## Gaps vs MECE.md
- Opener promise and peek (1.1 + 4.2); credit line and "via X" source tag (1.3); fixed texts (closer, trivia sign) (1.1).
- Band video fit mode crop|blur|vertical and seconds (2.2); `contained` photo mode (2.3).
- Trivia opponent and options, ROA truth/payoff/proof/cta (4.4).
- Trivia critter host: character, moods, beats (2.5 + 6.5).
- No leaf for swapping the underlying idea: a different story, question or round (new: 4.5).
- Backdrop is a closed set of 4 (3.1).
