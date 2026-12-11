# Wild Card · craft library (seeds for Lucas to keep or cut)

*Drafted 2026-12-05 from a read-only mining pass over the pillars' decision registers, the lessons
in memory, the look notes, the caption voice and `impeccable`. Decision G1 in `generator.md`: one
shared library, read whole for every post. The architect picks the notes this post risks and writes
their counters into its charter. Nothing here is a prompt yet: at build, every note goes through the
prompt-review lens (altitude, no example pollution, no contradictions). The "Looks like" lines are
for recognising the weakness, and become short and general before they reach a model.*

Path keys: mem/ = Claude memory · EXD = planning/Explainer Reels/DECISIONS.md · MDP =
planning/AI Mini Docs/PLAN.md · MLP = planning/MD-LFD Revisions/PLAN.md · AUD =
planning/Social Hub/lfd-md-writing-audit.md · TRG = planning/Trial Reels/VIEWER_FEEDBACK_GAP_ANALYSIS_2026-09-29.md ·
FNP / FNS = planning/Field Notes/PLAN.md / DESIGN_SPEC.md · MED = planning/Memes/DECISIONS.md ·
README = explainers/design/helios-design-system/README.md · imp/ = impeccable references.

## Writing

**W1. Reports the event, not why it matters.**
- Looks like: announcement verbs, "X says / may", source credits on screen, the payoff saved for the caption.
- Why models do it: they copy the source's press-release tone, and crediting a source or holding back the payoff feels safe.
- Counter: say the thing itself and what it changes for the viewer. Credit a claim only when it is disputed, exclusive or the company's own, inside the line.
- Check: someone who reads only this line knows what happened and why they should care.
- From: AUD; mem/lfd-md-hook-first-copy.md; lib/news-writer/prompts.ts; TRG; MDP MD-126, MD-134; MED ME-117.

**W2. Plain words carrying ideas the viewer never met.**
- Looks like: trade terms, named benchmarks, stacked nouns, simple words that teach something false, leaning on earlier posts.
- Why models do it: they check the words, not whether the viewer already has the idea.
- Counter: say what a thing does before what it's called. Every idea the line turns on is one the viewer has or the post shows. Simple may leave detail out, never say something untrue. Each post stands alone.
- Check: a non-technical viewer with no context can restate the point correctly.
- From: TRG; AUD; mem/prompt-contradictions-ex4-188.md; mem/syllabus-framed-for-reel.md; mem/explainers-audience-v6.md.

**W3. Machine tells, filler and repetition.**
- Looks like: hype, stock AI words, "not X but Y", staged reveals, forced threes, em dashes, a body that repeats the headline, engagement bait.
- Why models do it: these are their default rhythms for "engaging", and they read repetition as emphasis.
- Counter: every word earns its place, and each line adds what the last left out. Say it once, plainly, as a person would.
- Check: no tell from the short-copy checklist remains, and cutting any word would lose meaning.
- From: lib/wild-card/copy/short-copy.ts; lib/social/voice/helios-voice.md; planning/Caption Voice/PLAN.md; mem/carousel-writer-engaging-direction.md; imp/distill.md.

**W4. Formula and tease instead of the fact.**
- Looks like: every line on the same frame, a structure copied from an example, a teaser that hides the subject, a curiosity gap the viewer can't name.
- Why models do it: they copy the shape of whatever example they were shown, and add tricks to seem interesting.
- Counter: state the main thing outright and let its most striking true detail colour it. One device at most. A gap only creates curiosity when the viewer knows exactly what they're missing.
- Check: the line couldn't sit on another post unchanged, and no two lines share a frame.
- From: mem/carousel-writer-engaging-direction.md; MLP W8 (reverted), W10, W11; lib/field-notes/write/prompts.ts; mem/explainers-curiosity-gap.md.

## Visual noise and hierarchy

**V1. Too many things to look at at once.**
- Looks like: several elements of equal weight, no clear first look, every fact drawn, two mediums in one frame.
- Why models do it: they add to cover everything; each element seems justified alone, and nobody judges the whole.
- Counter: one focal point per frame; everything else quieter through light, value and size; one medium per frame; an element with no job goes.
- Check: blur the frame: first, second and third are obvious, and the first is the point.
- From: mem/explainer-2-decisions.md ("really BUSY"); EXD EX3-44, EX3-117; planning/Real Case Reels/DECISIONS.md RC-40; MDP MD-132; README; making.md §3; imp/distill.md, layout.md.

**V2. Cards, tiles and labels standing in for the thing.**
- Looks like: text tiles explaining a concept, empty cards, lone icons, labels on everything, text repeating the narration.
- Why models do it: a labelled box is the cheapest way to "show" an idea they can't stage.
- Counter: show the real thing doing the thing. Text names, never explains. Label only what the eye or ear can't get otherwise. A card is the last resort.
- Check: remove every card and label, and the picture still shows what happens.
- From: planning/Real Case Reels/DECISIONS.md RC-42; EXD EX4-160, EX4-173; MDP MD-126; imp/craft-floor.md.

**V3. Effects and styling with no job.**
- Looks like: glows, highlight boxes, gradient orbs, texture, restless motion, decorative buttons or progress pips.
- Why models do it: they signal "designed" by adding effects, one style layer per taste note.
- Counter: every mark, effect and movement has a job you can name. Depth comes from light; motion is calm and has a reason.
- Check: you can name each effect's job; any effect without one comes off.
- From: mem/explainer-2-decisions.md; mem/drama-visual-safe-wins.md; FNP (notebook styling, reverted); MLP MC7, MC9; imp/quieter.md.

## Negative space

**N1. Space left undecided: crammed, hollow or flat.**
- Looks like: text squeezed into tight boxes, marks touching edges, a small subject on a big empty ground, even gaps everywhere.
- Why models do it: they fill every gap or keep a template's emptiness; they never set space by meaning.
- Counter: set each frame's space on purpose for its job (isolate, open, or crowd). The subject takes its share and reads at phone size. Focus comes from light, value and size, never from emptiness alone. Clear space around faces, marks and text. Tight inside a group, generous between groups.
- Check: the focal point is large and has room, every empty area does a job, and groups read as groups.
- From: EXD EX3-44, EX3-117 (reversed by EX4-145), EX4-160; README; MLP C2, MC12–13; mem/meme-boxes-generous.md; imp/layout.md.

## Color

**C1. Accent everywhere, palette drift.**
- Looks like: orange as decoration on several things, new accent colours, purple-blue gradients, a thing changing colour between frames, meaning carried by colour alone.
- Why models do it: they read colour as energy and add accents for emphasis.
- Counter: neutrals carry the frame. Orange marks the one place the eye should land; green is the second voice, for structure. Other colours come only from the look, each with a fixed job. A thing keeps its colour across the post.
- Check: every orange mark has a named job, and no colour falls outside the look's palette.
- From: explainers/design/helios.look.ts; README; EXD EX4-170, EX6-05; the look notes; imp/colorize.md.

## Text on screen

**T1. Text that can't be read in time.**
- Looks like: a paragraph on a short still, long headlines, small type, light weights on dark grounds, low contrast.
- Why models do it: they fit the type to the copy instead of cutting the copy to fit the eye.
- Counter: on-screen words read in one pass at a glance. Cut or split before shrinking. Never below the look's minimum size; contrast measured against what's behind the text.
- Check: at phone size every word meets the look's minimum size and contrast, and can be read aloud in the time it's on screen.
- From: TRG; EXD EX3-45; lib/social/render/daily-carousels.look.ts; explainers/recipe/frame.md; FNS §3, §5.

**T2. Text placed without looking.**
- Looks like: words over faces or the subject, under the platform's buttons, off the frame, a word broken across lines.
- Why models do it: they place text at fixed spots, not where the picture leaves room.
- Counter: words go on measured calm areas, clear of faces, the subject and the platform's covered areas; lines break between phrases.
- Check: no text over a face or the subject, cut by an edge, or in a covered area.
- From: MDP MD-140; mem/drama-visual-safe-wins.md; EXD EX3-92; explainers/recipe/frame.md; helios_text_engine/spec.json.

## Durable assets

**D1. Identity marks misused, overused or missing.**
- Looks like: a cropped or tinted logo, our mark on every slide, a series post without its mark, a mascot drawn off-model, our marks smothering a borrowed look.
- Why models do it: they sprinkle the logo as decoration and redraw characters from memory.
- Counter: use each durable asset exactly as its look note defines it. The Helios mark appears whole, with clear space, where it signs the post, or not at all. A series post carries that series' assets. When the borrowed look is the trick, our marks stay light.
- Check: every durable asset obeys its note's "never" list, and where and how often each mark appears is deliberate.
- From: README; helios.look.ts; planning/AI Events/DECISIONS.md AE-26 ("a logo makes a post read as an ad"); MLP D25; making.md.

## Assets and sourcing

**S1. The picture doesn't show the subject well.**
- Looks like: stock or generic AI images, a logo instead of a photo, baked-in text, watermarks, half-cut faces, tiny or dark subjects, stretched low-res images.
- Why models do it: they take the first keyword match and fit it to a box without checking the subject or crop.
- Counter: every picture shows this post's own subject, whole, large and clear. A logo names something; it never stands in for a scene.
- Check: the image couldn't sit on another post unchanged, and its subject reads at phone size.
- From: MLP D18, D21, D22, D24; lib/lfd/last-few-days.look.ts; mem/drama-visual-safe-wins.md; MDP MD-16; mem/real-or-ai-pivot.md.

**S2. Media that misleads, or isn't there.**
- Looks like: a named person with no picture, one subject drawn in several styles, absurd scale, a drawing that could pass for a photo, AI images of real people, an edited meme figure.
- Why models do it: they plan from what they imagine exists, then improvise when it's missing.
- Counter: every asset has a confirmed source and a fallback before anything is made. One depiction per subject; true scale; never change what real media shows; drawn things stay visibly drawn.
- Check: each planned asset names its source and fallback, and no subject changes style or truth.
- From: MDP (iteration-2 notes, "UNACCEPTABLE"); drama.look.ts; EXD EX4-154, EX3-137; mem/real-or-ai-pivot.md; MED ME-12.

## Cohesion and landing

**L1. Hook, picture and point drift apart.**
- Looks like: a hook picture unrelated to the message, side stories, several open loops, a caption telling another story.
- Why models do it: each piece is made by a step that never sees the whole post.
- Counter: one question or point runs from the hook to the close, and every element answers to it. One loop open at a time; the caption continues the same story.
- Check: state the post's point in a sentence; every element serves it, and the caption opens nothing new.
- From: mem/drama-one-question-cohesion.md (MD-159); mem/explainers-3-3-story-and-close.md; TRG.

**L2. The borrowed trick used wrong.**
- Looks like: a format used against its own logic, a comparison the viewer must already understand, slots filled with facts, the inspiring post's bait copied instead of its device.
- Why models do it: they copy the surface of the inspiring post, not the reason it worked.
- Counter: name why the inspiring post worked and keep that device faithful; make it carry our point on its own, with the link visible inside the post. Take the device, never the bait.
- Check: someone who never saw the inspiring post gets the point, and the format's own logic still holds.
- From: mem/analogy-never-assumes-the-link.md; MED ME-91–93, ME-125; planning/Memes/GOLDEN_SET.md; AUD; making.md §2.

**L3. The viewer leaves with nothing they can use.**
- Looks like: obvious tips, opinions with no how-to, vague claims, talk about AI instead of a change people can picture.
- Why models do it: they summarise what was said instead of pulling out what a viewer can do or picture.
- Counter: hand over one concrete thing: the exact how, the number, the consequence or the named resource. Truth matters more than pull.
- Check: name what the viewer can do, use or picture afterwards; if nothing, it fails.
- From: mem/field-notes-tip-lab.md; FNP ("far too simple, far too obvious"); planning/MD-LFD Revisions/TRAITS.md; planning/Caption Voice/PLAN.md.

## Where the rest goes

- **Writing contexts** (what each kind of writing must do: on-image line, slide copy, narration,
  caption, CTA) become the writing node's knowledge (G4). The mining pass found per-context lessons
  with sources; they're drafted at build, at the right altitude.
- **Numbers** (minimum sizes, safe areas, contrast ratios, character caps) are look-specific or
  measurable, so they stay in the look notes and code, never in this library.

## Contradictions found

Proposed rule of precedence, so most resolve without a call: **a look note wins inside its own look;
Helios's own decisions win over `impeccable`; a newer decision wins over an older one; current code
wins over a stale doc.** That settles eyebrows (Helios uses them; `impeccable` bans them), Title
Case (Field Notes' own look vs the general checklist), Roboto body weight (each look sets its own),
texture and extra colours (Drama, Field Notes and Explainers looks), meme framing (ME-141 is newer),
and the stale caps (code wins).

Left for Lucas:
- **Negative space.** README: "negative space is the design" vs EX4-145: "never by emptiness",
  which reversed EX3-117's "at least half the frame empty". N1 reconciles them: space is set on
  purpose per frame, and focus never comes from emptiness alone.
- **Hedges on screen.** The news writer keeps a source's hedges; MD-126 keeps hedges off screen. W1
  reconciles them: say the thing itself, and credit a claim inside the line only when it's
  disputed, exclusive or the company's own.
- Out of the generator's scope (caption voice owns them): emoji in captions, and the Helios line's
  wording.
