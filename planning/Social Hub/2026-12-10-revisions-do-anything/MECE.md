# Every change a post can take (MECE tree, draft 3: grounded in code)

For building and testing only (D12). The editor never sees this as a menu.
Grounded 2026-12-10 by a read-only survey of every content type: `survey-*.md` in this folder.

Every change is one point in three dimensions:
- **WHAT** changes: the branches below.
- **WHERE**: the whole post, one or more slides or scenes, or a moment or span in time ("at 0:12", "from scene 2 to the end", "when he says 'Nvidia'").
- **HOW**: add, remove, replace, modify (change some property), or move (in space or time).

A test case = one leaf × one WHERE × one HOW, on a content type that has that leaf (matrix at the end).

## 1. Words
1.1 On-screen text: headline, body, setup line, kicker, labels, hand-written lines, stat figure and note, photo caption, cover hook / promise, follow-slide line, full-story cue, fixed lines (closer, signs, hand-off, call to action)
  - wording, length, tone, reading level, line breaks
1.2 Facts: a claim, number, name, date, event detail, quote (always fact-checked; quotes and numbers come from the source, never freehand)
1.3 Sources and credits: source line ("via X"), photo credits, Sources / Photos block, host / handle
1.4 Spoken words (video): voiceover script lines, spoken question at the close
1.5 Captions on video: burned-in subtitle text, grouping and timing, caption look
1.6 Instagram caption: whole text, hook line, per-story recap lines, "how to try" lines, call to action, viewer stake, Helios line, emoji, length
1.7 Hashtags and mentions
1.8 Pronunciation: how the voice says a name or term (captions keep the real spelling)

## 2. Visuals
2.1 Photos and images: which photo, subject, kind (news photo, person, scene, logo, meme, AI-made, poster), the source behind it
2.2 Video clips: which clip, in and out points, length, fit (crop | blur | vertical), a slide shown as video
2.3 Framing: crop / focus point, zoom, contained vs full-bleed, who is in frame, flip
2.4 Image treatment: fade, darken, dim, blur, tint, card vs bleed, cutout, background removal, plates (logo plate, meme plate)
2.5 Graphic elements: logos, icons, badges, stickers, characters (the trivia host critter, drawn props), marks, arrows, speech bubbles
2.6 Charts, figures and artifacts drawn on the slide (bar, trend, before/after, a tweet, a headline, a filing excerpt)
2.7 Generated imagery prompts: what an AI-made image or clip should show

## 3. Look
3.1 Colors: canvas / backdrop / grade / look, text color, highlight words, name color, accent
3.2 Type: size, weight, case, line spacing, alignment, which words are highlighted (span roles), fit floors
3.3 Layout: template / variant, position and size of every element, text anchor top/bottom, photo placement, text kept off the subject, spreads (one photo across two slides)
3.4 Brand elements: Helios mark, handle, page number / counter, progress bar, masthead
3.5 Custom design for one slide or scene when the template has no setting for it (D5, D6: follows the type's and the hub's design system)
3.6 Whole-post design choice: one look or canvas applied to every slide (AI Events look, LFD canvas, text on screen grade)

## 4. Structure
4.1 Slides or scenes: add, remove, split, merge, reorder, duplicate; story count
4.2 Cover: which slide or frame is the cover, cover mode (mosaic, meme, AI image, bleed, split, logo, icon), choosing among cover options
4.3 Story arc: hook, order the story is told in, peak, ending / call to action
4.4 Interactive bits: trivia question, options, correct answer, AI opponent's pick; Real or AI? truth, reveal line, proof
4.5 Swap the underlying item: a different story, tip, event, question or round in this slot (draws from the type's own pool and keeps its rules)

## 5. Sound (video types)
5.1 Voiceover: voice, speed, emphasis, pauses, re-record one line
5.2 Music: track, mood, volume, start / stop, change at a moment, drop, swell, fades, ducking under voice; Instagram song and its volume mix
5.3 Sound effects: which (impact, whoosh, foley, tick, pop, sting, hook sound), where, volume, add or remove
5.4 Mix: overall loudness, balance between voice, music and effects, silence at a moment; the clip's own audio

## 6. Timing and motion (video types)
6.1 Length: total running time, one scene's length
6.2 Pacing: cut speed, hold on a moment, pauses after lines, speed up or slow down a span
6.3 Sync: an element, cut or sound landing on a word or a beat (word anchors)
6.4 Transitions between scenes
6.5 Animation: how text, photos and characters enter, move and leave; camera moves (push, drift, pan, zoom); character moods and beats; motion of a generated clip
6.6 Opening effect: the hook effect at the start (glitch, VHS, invert, …), its timing pattern and its sound

## Out of scope (by decision)
- Scheduling, posting time, Trial vs Main feed (their own actions).
- Shared template or code changes (D5).

## Which leaves each type has (from the code survey)
| Type | Has | Notes |
|---|---|---|
| Carousels | 1.1–1.3, 1.6, 2.1, 2.3–2.6, 3.1–3.6, 4.1–4.3, 4.5 | No hashtags by house rule; spreads pair two slides |
| Last Few Days | 1.1–1.3, 1.6, 2.1–2.5, 3.1–3.3, 3.6, 4.1–4.3, 4.5 | Golden video slides are silent clips |
| AI Events | 1.1–1.3, 1.6, 1.7, 2.1, 2.5, 3.3, 3.4, 3.6, 4.1–4.3, 4.5 | Event facts come only from the ingest; posters never cropped |
| Field Notes | 1.1–1.3, 1.6, 1.7, 2.1, 2.3, 2.4, 3.1–3.3, 4.1–4.3, 4.5 | Cover photo must show a face |
| Morning Download (Stories) | 1.1–1.3, 2.1–2.4, 3.1, 3.3, 3.4, 4.1, 4.2, 4.5, 5.4 | Stories have no Instagram caption |
| AI Trivia | 1.1, 1.2, 2.5, 3.2, 4.4, 4.5, 5.2–5.4, 6.1–6.5 | Two clips joined by a seam |
| Real or AI? | 1.1–1.3, 2.1, 2.3, 3.3, 4.1, 4.4, 4.5 | 50/50 real/AI must hold |
| Text on screen | 1.1–1.3, 1.6, 1.7, 2.1, 2.7, 3.1, 3.6, 5.2, 5.3, 6.5, 6.6 | Song is attached by Instagram (choice + volume only) |
| Explainers | 1.1–1.7, 3.1, 3.5, 4.1, 4.3, 5.1–5.4, 6.1–6.5 | All drawn, no photos |
| AI Drama | 1.1–1.8, 2.1–2.7, 3.1–3.3, 3.5, 4.1, 4.3, 5.1–5.4, 6.1–6.5 | No cover field |
